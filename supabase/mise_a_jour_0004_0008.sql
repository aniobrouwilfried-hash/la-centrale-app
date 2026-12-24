-- LA CENTRALE — mise à jour groupée (migrations 0004 à 0008). Peut être exécutée plusieurs fois.
begin;
-- LA CENTRALE — Affectation assistée ou automatique des commandes
-- Trois modes, choisis dans Back-office → Réglages :
--   manuel : l'agent choisit le livreur dans la liste (comportement d'origine) ;
--   semi   : l'algorithme propose les meilleurs livreurs, l'agent valide d'un clic ;
--   auto   : la mission est proposée automatiquement au meilleur livreur dès la
--            confirmation du client ; s'il refuse ou ne répond pas à temps, elle
--            passe au suivant. L'agent garde la main pour corriger.
-- À exécuter une fois dans le SQL Editor de Supabase, après 0001, 0002 et 0003.

alter table public.settings
  add column if not exists dispatch_mode text not null default 'semi' check (dispatch_mode in ('manuel', 'semi', 'auto')),
  add column if not exists offer_timeout_min int not null default 5 check (offer_timeout_min between 1 and 60);

-- Livreurs ayant déjà refusé (ou laissé expirer) une commande : on ne la leur repropose pas.
create table if not exists public.dispatch_refusals (
  order_id uuid not null references public.orders (id) on delete cascade,
  livreur_id uuid not null references public.livreurs (id) on delete cascade,
  reason text not null default '',
  at timestamptz not null default now(),
  primary key (order_id, livreur_id)
);
alter table public.dispatch_refusals enable row level security;
drop policy if exists dispatch_refusals_staff on public.dispatch_refusals;
create policy dispatch_refusals_staff on public.dispatch_refusals for select using (public.is_staff());
grant select on public.dispatch_refusals to authenticated;

-- ------------------------------------------------------------
-- Classement des livreurs pour une commande (sans GPS en continu) :
--   obligatoire : vérifié, en service, compte actif, sous sa capacité, n'a pas refusé ;
--   + 50 livraison dans sa zone, + 30 collecte dans sa zone ;
--   - 15 par mission en cours ;
--   + jusqu'à 20 selon la fiabilité sur 30 jours (livrées / (livrées + échecs)) ;
--   + 2 par module de formation validé (max 10) ;
--   + jusqu'à 10 pour l'équité (temps écoulé depuis sa dernière mission).
-- ------------------------------------------------------------
create or replace function public.dispatch_rank(p_order uuid)
returns table (livreur_id uuid, badge_code text, full_name text, zone text, load int, score int, reasons text)
language sql stable security definer set search_path = public as $$
  with o as (
    select o.*, v.zone as pickup_zone from public.orders o join public.vendeurs v on v.id = o.vendeur_id where o.id = p_order
  ),
  cand as (
    select l.id, l.badge_code, p.full_name, l.zone, l.capacity,
      (select count(*) from public.orders x where x.livreur_id = l.id and x.status in ('affectee', 'acceptee', 'collectee', 'echec'))::int as load,
      (select count(*) from public.orders x where x.livreur_id = l.id and x.delivered_at > now() - interval '30 days')::int as ok30,
      (select count(distinct e.order_id) from public.order_events e join public.orders x on x.id = e.order_id
         where x.livreur_id = l.id and e.type = 'echec' and e.at > now() - interval '30 days')::int as ko30,
      (select count(*) from public.training_progress t where t.livreur_id = l.id and t.passed)::int as modules,
      (select max(x.assigned_at) from public.orders x where x.livreur_id = l.id) as last_assigned
    from public.livreurs l join public.profiles p on p.id = l.id, o
    where l.status = 'verifie' and l.available and p.active
      and not exists (select 1 from public.dispatch_refusals r where r.order_id = o.id and r.livreur_id = l.id)
  ),
  scored as (
    select c.*,
      (case when c.zone = o.zone then 50 else 0 end) as s_zone,
      (case when c.zone = o.pickup_zone then 30 else 0 end) as s_pickup,
      (-15 * c.load) as s_load,
      (case when c.ok30 + c.ko30 = 0 then 10 else round(20.0 * c.ok30 / (c.ok30 + c.ko30))::int end) as s_rel,
      least(c.modules * 2, 10) as s_train,
      (case when c.last_assigned is null then 10 else least(10, floor(extract(epoch from now() - c.last_assigned) / 360)::int) end) as s_fair
    from cand c, o
    where c.load < c.capacity
  )
  select s.id, s.badge_code, s.full_name, s.zone, s.load,
    (s.s_zone + s.s_pickup + s.s_load + s.s_rel + s.s_train + s.s_fair)::int as score,
    concat_ws(' · ',
      case when s.s_zone > 0 then 'zone de livraison' end,
      case when s.s_pickup > 0 then 'zone de collecte' end,
      case when s.load = 0 then 'libre' else s.load || ' en cours' end,
      'fiabilité ' || s.s_rel || '/20',
      case when s.s_train > 0 then (s.s_train / 2) || ' module(s)' end) as reasons
  from scored s
  order by score desc, s.load, s.last_assigned nulls first
$$;

-- Pour le back-office : les 5 meilleures propositions.
create or replace function public.dispatch_suggestions(p_order uuid)
returns table (livreur_id uuid, badge_code text, full_name text, zone text, load int, score int, reasons text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('admin', 'dispatch') then raise exception 'Non autorisé'; end if;
  return query select * from public.dispatch_rank(p_order) limit 5;
end $$;

-- Propose la commande au meilleur livreur disponible (usage interne).
create or replace function public.dispatch_auto(p_order uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare o public.orders; best record;
begin
  select * into o from public.orders where id = p_order for update skip locked;
  if o.id is null or o.status <> 'confirmee' or o.livreur_id is not null then return false; end if;
  select * into best from public.dispatch_rank(p_order) limit 1;
  if best.livreur_id is null then
    if not exists (select 1 from public.order_events where order_id = p_order and type = 'aucun_livreur' and at > now() - interval '30 minutes') then
      perform public.log_event(p_order, 'aucun_livreur', 'Aucun livreur disponible : à affecter manuellement', 'Affectation automatique');
    end if;
    return false;
  end if;
  update public.orders set livreur_id = best.livreur_id, status = 'affectee', assigned_at = now() where id = p_order;
  perform public.log_event(p_order, 'affectee', best.badge_code || ' (score ' || best.score || ')', 'Affectation automatique');
  return true;
end $$;

-- Affecte une commande à la meilleure proposition (mode semi : un clic de l'agent).
create or replace function public.staff_assign_best(p_order uuid)
returns text language plpgsql security definer set search_path = public as $$
declare best record;
begin
  if not public.has_role('admin', 'dispatch') then raise exception 'Non autorisé'; end if;
  select * into best from public.dispatch_rank(p_order) limit 1;
  if best.livreur_id is null then raise exception 'Aucun livreur disponible pour cette commande'; end if;
  perform public.staff_assign(p_order, best.livreur_id);
  return best.badge_code;
end $$;

-- Tâche de fond, appelée par les écrans ouverts (livreurs et équipe) toutes les 30 s :
--  1. les propositions sans réponse après le délai repassent au livreur suivant ;
--  2. en mode auto, les commandes confirmées en attente sont proposées.
create or replace function public.dispatch_tick()
returns int language plpgsql security definer set search_path = public as $$
declare s public.settings; r record; n int := 0;
begin
  if auth.uid() is null then return 0; end if;
  select * into s from public.settings where id = 1;
  if s.dispatch_mode = 'manuel' then return 0; end if;
  for r in
    select id, livreur_id from public.orders
    where status = 'affectee' and assigned_at < now() - make_interval(mins => s.offer_timeout_min)
    for update skip locked
  loop
    insert into public.dispatch_refusals (order_id, livreur_id, reason) values (r.id, r.livreur_id, 'sans réponse')
      on conflict do nothing;
    update public.orders set status = 'confirmee', livreur_id = null, assigned_at = null where id = r.id;
    perform public.log_event(r.id, 'proposition_expiree', 'Pas de réponse en ' || s.offer_timeout_min || ' min', 'Affectation automatique');
    n := n + 1;
  end loop;
  if s.dispatch_mode = 'auto' then
    for r in select id from public.orders where status = 'confirmee' and livreur_id is null order by confirmed_at limit 20 loop
      if public.dispatch_auto(r.id) then n := n + 1; end if;
    end loop;
  end if;
  return n;
end $$;

-- Refus du livreur : on note le refus pour ne pas lui reproposer, puis (mode auto) on passe au suivant.
create or replace function public.livreur_respond(p_order uuid, p_accept boolean, p_reason text default '')
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.livreur_id is distinct from auth.uid() or o.status <> 'affectee' then raise exception 'Mission non disponible'; end if;
  if p_accept then
    update public.orders set status = 'acceptee' where id = p_order;
    perform public.log_event(p_order, 'acceptee');
  else
    insert into public.dispatch_refusals (order_id, livreur_id, reason) values (p_order, auth.uid(), coalesce(p_reason, ''))
      on conflict do nothing;
    update public.orders set status = 'confirmee', livreur_id = null, assigned_at = null where id = p_order;
    perform public.log_event(p_order, 'refusee', p_reason);
    if (select dispatch_mode from public.settings where id = 1) = 'auto' then
      perform public.dispatch_auto(p_order);
    end if;
  end if;
end $$;

-- Confirmation du client : en mode auto, la mission part tout de suite au meilleur livreur.
create or replace function public.client_confirm(p_token text, p_address text, p_landmark text, p_lat double precision, p_lng double precision, p_slot text, p_instructions text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select o2.* into o from public.orders o2 join public.order_secrets s on s.order_id = o2.id
  where s.client_token = p_token and length(p_token) >= 24 for update of o2;
  if o.id is null then raise exception 'Lien invalide'; end if;
  if o.status not in ('en_attente_client', 'confirmee', 'echec') then raise exception 'La commande ne peut plus être modifiée'; end if;
  update public.orders set
    address = coalesce(nullif(trim(p_address), ''), address),
    landmark = coalesce(p_landmark, landmark),
    lat = coalesce(p_lat, lat), lng = coalesce(p_lng, lng),
    slot = coalesce(nullif(p_slot, ''), slot),
    instructions = coalesce(p_instructions, instructions),
    status = case when status = 'en_attente_client' then 'confirmee'::public.order_status else status end,
    confirmed_at = coalesce(confirmed_at, now())
  where id = o.id;
  perform public.log_event(o.id, case when o.status = 'en_attente_client' then 'confirmee_client' else 'modifiee_client' end, '', 'Client');
  if o.status = 'en_attente_client' and (select dispatch_mode from public.settings where id = 1) = 'auto' then
    perform public.dispatch_auto(o.id);
  end if;
end $$;

-- Droits
revoke execute on function public.dispatch_rank(uuid), public.dispatch_auto(uuid) from public, anon, authenticated;
revoke execute on function public.dispatch_suggestions(uuid), public.staff_assign_best(uuid), public.dispatch_tick() from public, anon;
grant execute on function public.dispatch_suggestions(uuid), public.staff_assign_best(uuid), public.dispatch_tick() to authenticated;
grant execute on function public.client_confirm(text, text, text, double precision, double precision, text, text) to anon, authenticated;
grant execute on function public.livreur_respond(uuid, boolean, text) to authenticated;
-- LA CENTRALE — Score qualité des livreurs (0 à 100), visible par le livreur et utilisé par l'affectation.
-- À exécuter une fois dans le SQL Editor de Supabase, après 0004.
--
-- Barème (100 points) :
--   Formation          25  points par module validé, selon son importance et la note au quiz
--   Fiabilité          20  livraisons réussies / (réussies + échecs), 30 derniers jours
--   Avis clients       20  moyenne des étoiles données par les clients, 90 derniers jours
--   Ponctualité        10  livraisons faites dans le créneau choisi par le client, 30 jours
--   Réactivité         10  propositions acceptées / (acceptées + refusées + sans réponse), 30 jours
--   Rigueur financière 10  reversements validés sans écart et faits en moins de 24 h, 30 jours
--   Expérience          5  1 point par tranche de 10 livraisons réussies
-- Un nouveau livreur part avec 70 % des points des critères sans historique, pour ne pas être pénalisé.
-- Niveaux : Bronze < 50, Argent 50–69, Or 70–84, Platine ≥ 85.

-- ------------------------------------------------------------
-- Modules de formation et leur poids
-- ------------------------------------------------------------
create table if not exists public.training_modules (
  slug text primary key,
  title text not null,
  points numeric not null check (points > 0)
);
insert into public.training_modules (slug, title, points) values
  ('securite-routiere', 'Sécurité routière à moto', 7),
  ('procedures', 'Procédures LA CENTRALE', 6),
  ('relation-client', 'Relation client', 5),
  ('argent', 'Gérer l''argent encaissé', 4),
  ('bases-du-droit', 'Bases du droit pour le livreur', 3)
on conflict (slug) do update set title = excluded.title, points = excluded.points;
alter table public.training_modules enable row level security;
drop policy if exists training_modules_read on public.training_modules;
create policy training_modules_read on public.training_modules for select to authenticated using (true);
grant select on public.training_modules to authenticated;

-- ------------------------------------------------------------
-- Avis des clients (1 à 5 étoiles), une fois par commande livrée
-- ------------------------------------------------------------
create table if not exists public.client_ratings (
  order_id uuid primary key references public.orders (id) on delete cascade,
  livreur_id uuid not null references public.livreurs (id) on delete cascade,
  stars int not null check (stars between 1 and 5),
  comment text not null default '',
  at timestamptz not null default now()
);
create index if not exists client_ratings_livreur on public.client_ratings (livreur_id, at);
alter table public.client_ratings enable row level security;
drop policy if exists client_ratings_read on public.client_ratings;
create policy client_ratings_read on public.client_ratings for select to authenticated
  using (public.is_staff() or livreur_id = auth.uid());
grant select on public.client_ratings to authenticated;

create or replace function public.client_rate(p_token text, p_stars int, p_comment text default '')
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select o2.* into o from public.orders o2 join public.order_secrets s on s.order_id = o2.id
  where s.client_token = p_token and length(p_token) >= 24;
  if o.id is null then raise exception 'Lien invalide'; end if;
  if o.status not in ('livree', 'cloturee') or o.livreur_id is null then raise exception 'Vous pourrez noter la livraison une fois le colis reçu'; end if;
  if p_stars is null or p_stars < 1 or p_stars > 5 then raise exception 'Note invalide'; end if;
  insert into public.client_ratings (order_id, livreur_id, stars, comment)
  values (o.id, o.livreur_id, p_stars, left(coalesce(p_comment, ''), 500))
  on conflict (order_id) do nothing;
  if not found then raise exception 'Vous avez déjà noté cette livraison'; end if;
  perform public.log_event(o.id, 'avis_client', p_stars || '/5', 'Client');
  if p_stars <= 2 then
    insert into public.tickets (order_id, opened_by_label, priority, category, description)
    values (o.id, 'Client ' || o.recipient_name, 'P3', 'avis', 'Avis ' || p_stars || '/5 : ' || left(coalesce(p_comment, ''), 1500));
  end if;
end $$;

-- L'avis est-il déjà donné ? (pour la page client)
create or replace function public.client_rating(p_token text)
returns int language sql stable security definer set search_path = public as $$
  select r.stars from public.client_ratings r join public.order_secrets s on s.order_id = r.order_id
  where s.client_token = p_token and length(p_token) >= 24
$$;

-- ------------------------------------------------------------
-- Calcul du score (usage interne)
-- ------------------------------------------------------------
-- Heures de début et de fin d'un créneau du type « 10h – 12h » ou « 10h-12h ».
create or replace function public.slot_hours(p_slot text, out h1 int, out h2 int)
language sql immutable as $$
  select (regexp_match(p_slot, '(\d{1,2})\s*h'))[1]::int,
         (regexp_match(p_slot, '\d{1,2}\s*h.*?(\d{1,2})\s*h'))[1]::int
$$;

create or replace function public.compute_livreur_score(p_livreur uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  d30 timestamptz := now() - interval '30 days';
  v_form numeric; v_form_detail jsonb;
  ok int; ko int; v_rel numeric;
  n_rat int; avg_rat numeric; v_avis numeric;
  n_slot int; n_on_time int; v_ponct numeric;
  n_acc int; n_ref int; v_react numeric;
  n_pay int; n_pay_ok int; v_fin numeric;
  n_total int; v_exp numeric;
  total numeric; lvl text;
begin
  -- Formation
  select coalesce(sum(case when t.passed then m.points * t.best_score::numeric / nullif(t.total, 0) else 0 end), 0),
         coalesce(jsonb_agg(jsonb_build_object('slug', m.slug, 'title', m.title, 'max', m.points,
           'points', round(case when t.passed then m.points * t.best_score::numeric / nullif(t.total, 0) else 0 end, 1),
           'passed', coalesce(t.passed, false), 'best', t.best_score, 'total', t.total) order by m.points desc), '[]'::jsonb)
    into v_form, v_form_detail
  from public.training_modules m
  left join public.training_progress t on t.module_slug = m.slug and t.livreur_id = p_livreur;

  -- Fiabilité
  select count(*) filter (where e.type = 'livree'), count(*) filter (where e.type = 'echec') into ok, ko
  from public.order_events e where e.actor_id = p_livreur and e.at > d30 and e.type in ('livree', 'echec');
  v_rel := case when ok + ko = 0 then 14 else 20.0 * ok / (ok + ko) end;

  -- Avis clients
  select count(*), avg(stars) into n_rat, avg_rat from public.client_ratings
  where livreur_id = p_livreur and at > now() - interval '90 days';
  v_avis := case when n_rat = 0 then 14 else 20.0 * (avg_rat - 1) / 4 end;

  -- Ponctualité : livrée avant la fin du créneau (le jour prévu n'étant pas saisi, on regarde l'heure).
  select count(*), count(*) filter (where extract(hour from o.delivered_at at time zone 'Africa/Abidjan') < (public.slot_hours(o.slot)).h2)
    into n_slot, n_on_time
  from public.orders o
  where o.livreur_id = p_livreur and o.delivered_at > d30 and (public.slot_hours(o.slot)).h2 is not null;
  v_ponct := case when n_slot = 0 then 7 else 10.0 * n_on_time / n_slot end;

  -- Réactivité
  select count(*) into n_acc from public.order_events e where e.actor_id = p_livreur and e.type = 'acceptee' and e.at > d30;
  select count(*) into n_ref from public.dispatch_refusals r where r.livreur_id = p_livreur and r.at > d30;
  v_react := case when n_acc + n_ref = 0 then 7 else 10.0 * n_acc / (n_acc + n_ref) end;

  -- Rigueur financière
  select count(*) filter (where p.status in ('valide', 'ecart')),
         count(*) filter (where p.status = 'valide' and p.remitted_at is not null and p.remitted_at <= p.declared_at + interval '24 hours')
    into n_pay, n_pay_ok
  from public.payments p where p.livreur_id = p_livreur and p.declared_at > d30;
  v_fin := case when n_pay = 0 then 7 else 10.0 * n_pay_ok / n_pay end;

  -- Expérience
  select count(*) into n_total from public.order_events e where e.actor_id = p_livreur and e.type = 'livree';
  v_exp := least(5, floor(n_total / 10.0));

  total := round(v_form + v_rel + v_avis + v_ponct + v_react + v_fin + v_exp);
  lvl := case when total >= 85 then 'Platine' when total >= 70 then 'Or' when total >= 50 then 'Argent' else 'Bronze' end;

  return jsonb_build_object(
    'total', total, 'level', lvl,
    'components', jsonb_build_array(
      jsonb_build_object('key', 'formation', 'label', 'Formation', 'points', round(v_form, 1), 'max', 25, 'detail', v_form_detail),
      jsonb_build_object('key', 'fiabilite', 'label', 'Fiabilité', 'points', round(v_rel, 1), 'max', 20, 'ok', ok, 'ko', ko, 'new', ok + ko = 0),
      jsonb_build_object('key', 'avis', 'label', 'Avis clients', 'points', round(v_avis, 1), 'max', 20, 'count', n_rat, 'avg', round(coalesce(avg_rat, 0), 1), 'new', n_rat = 0),
      jsonb_build_object('key', 'ponctualite', 'label', 'Ponctualité', 'points', round(v_ponct, 1), 'max', 10, 'count', n_slot, 'on_time', n_on_time, 'new', n_slot = 0),
      jsonb_build_object('key', 'reactivite', 'label', 'Réactivité', 'points', round(v_react, 1), 'max', 10, 'accepted', n_acc, 'refused', n_ref, 'new', n_acc + n_ref = 0),
      jsonb_build_object('key', 'finances', 'label', 'Rigueur financière', 'points', round(v_fin, 1), 'max', 10, 'count', n_pay, 'ok', n_pay_ok, 'new', n_pay = 0),
      jsonb_build_object('key', 'experience', 'label', 'Expérience', 'points', v_exp, 'max', 5, 'delivered', n_total)
    ));
end $$;

-- Pour le livreur lui-même ou l'équipe.
create or replace function public.livreur_score(p_livreur uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v uuid := coalesce(p_livreur, auth.uid());
begin
  if v is null then raise exception 'Non autorisé'; end if;
  if v <> auth.uid() and not public.is_staff() then raise exception 'Non autorisé'; end if;
  if not exists (select 1 from public.livreurs where id = v) then raise exception 'Livreur inconnu'; end if;
  return public.compute_livreur_score(v);
end $$;

-- ------------------------------------------------------------
-- Affectation : le score qualité remplace fiabilité + formation (jusqu'à +40 points).
--   + 50 zone de livraison, + 30 zone de collecte, − 15 par mission en cours,
--   + score qualité × 0,4 (max 40), + équité (max 10).
-- ------------------------------------------------------------
create or replace function public.dispatch_rank(p_order uuid)
returns table (livreur_id uuid, badge_code text, full_name text, zone text, load int, score int, reasons text)
language sql stable security definer set search_path = public as $$
  with o as (
    select o.*, v.zone as pickup_zone from public.orders o join public.vendeurs v on v.id = o.vendeur_id where o.id = p_order
  ),
  cand as (
    select l.id, l.badge_code, p.full_name, l.zone, l.capacity,
      (select count(*) from public.orders x where x.livreur_id = l.id and x.status in ('affectee', 'acceptee', 'collectee', 'echec'))::int as load,
      (public.compute_livreur_score(l.id) ->> 'total')::int as quality,
      (select max(x.assigned_at) from public.orders x where x.livreur_id = l.id) as last_assigned
    from public.livreurs l join public.profiles p on p.id = l.id, o
    where l.status = 'verifie' and l.available and p.active
      and not exists (select 1 from public.dispatch_refusals r where r.order_id = o.id and r.livreur_id = l.id)
  ),
  scored as (
    select c.*,
      (case when c.zone = o.zone then 50 else 0 end) as s_zone,
      (case when c.zone = o.pickup_zone then 30 else 0 end) as s_pickup,
      (-15 * c.load) as s_load,
      round(c.quality * 0.4)::int as s_quality,
      (case when c.last_assigned is null then 10 else least(10, floor(extract(epoch from now() - c.last_assigned) / 360)::int) end) as s_fair
    from cand c, o
    where c.load < c.capacity
  )
  select s.id, s.badge_code, s.full_name, s.zone, s.load,
    (s.s_zone + s.s_pickup + s.s_load + s.s_quality + s.s_fair)::int as score,
    concat_ws(' · ',
      case when s.s_zone > 0 then 'zone de livraison' end,
      case when s.s_pickup > 0 then 'zone de collecte' end,
      case when s.load = 0 then 'libre' else s.load || ' en cours' end,
      'qualité ' || s.quality || '/100') as reasons
  from scored s
  order by score desc, s.load, s.last_assigned nulls first
$$;
revoke execute on function public.dispatch_rank(uuid), public.compute_livreur_score(uuid) from public, anon, authenticated;

-- Droits
revoke execute on function public.livreur_score(uuid) from public, anon;
grant execute on function public.livreur_score(uuid) to authenticated;
grant execute on function public.client_rate(text, int, text), public.client_rating(text) to anon, authenticated;
-- LA CENTRALE — Domicile vérifié, pièces complètes et notifications.
-- À exécuter une fois dans le SQL Editor de Supabase, après 0005.
--
-- Domicile : le livreur déclare sa commune, son quartier et la position GPS de son domicile.
-- Le système lui demande ensuite, trois soirs de suite et à une heure tirée au hasard
-- (par défaut entre 20 h et 22 h 30, heure d'Abidjan), d'envoyer sa position dans les 30 minutes.
-- Le domicile est validé quand la position déclarée et les trois positions envoyées tiennent
-- toutes dans un cercle de 100 mètres (distance maximale entre deux positions).
-- Les données du domicile sont dans une table à part, lisible seulement par le livreur et l'équipe.

-- ------------------------------------------------------------
-- Durcissement : personne ne modifie directement profils ou commerçants (tout passe par des fonctions).
-- ------------------------------------------------------------
revoke insert, update, delete on public.profiles, public.livreurs, public.vendeurs from anon, authenticated;

-- ------------------------------------------------------------
-- Réglages
-- ------------------------------------------------------------
alter table public.settings
  add column if not exists home_check_start time not null default '20:00',
  add column if not exists home_check_end time not null default '22:30',
  add column if not exists home_check_window_min int not null default 30 check (home_check_window_min between 10 and 180),
  add column if not exists home_radius_m int not null default 100 check (home_radius_m between 30 and 1000),
  add column if not exists home_checks_required int not null default 3 check (home_checks_required between 1 and 7),
  add column if not exists require_home_check boolean not null default true;

-- ------------------------------------------------------------
-- Pièces : CNI recto et verso, permis de conduire
-- ------------------------------------------------------------
alter table public.livreurs
  add column if not exists id_back_path text,
  add column if not exists license_path text,
  add column if not exists commune text not null default '',
  add column if not exists quartier text not null default '',
  add column if not exists home_status text not null default 'a_declarer'
    check (home_status in ('a_declarer', 'en_cours', 'valide', 'a_revoir'));
comment on column public.livreurs.id_doc_path is 'CNI recto';

create or replace function public.livreur_set_docs(p_photo text, p_id_front text, p_id_back text, p_license text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('livreur') then raise exception 'Réservé aux livreurs'; end if;
  if coalesce(p_photo, p_id_front, p_id_back, p_license) is null then raise exception 'Aucun document'; end if;
  -- Un chemin doit être dans le dossier du livreur.
  if exists (select 1 from unnest(array[p_photo, p_id_front, p_id_back, p_license]) x where x is not null and split_part(x, '/', 1) <> auth.uid()::text) then
    raise exception 'Document invalide';
  end if;
  update public.livreurs set
    photo_path = coalesce(p_photo, photo_path),
    id_doc_path = coalesce(p_id_front, id_doc_path),
    id_back_path = coalesce(p_id_back, id_back_path),
    license_path = coalesce(p_license, license_path),
    status = case when status = 'complement' then 'en_attente' else status end
  where id = auth.uid();
end $$;

-- Permis exigé pour les véhicules à moteur.
create or replace function public.needs_license(p_vehicle text) returns boolean
language sql immutable as $$ select coalesce(p_vehicle, 'moto') in ('moto', 'voiture', 'tricycle') $$;

-- Le commerçant ne lit plus la fiche du livreur (pièces, quartier, contact d'urgence) :
-- il reçoit seulement ce qui sert à le reconnaître au moment de la collecte.
drop policy if exists livreurs_read on public.livreurs;
create policy livreurs_read on public.livreurs for select to authenticated using (id = auth.uid() or public.is_staff());

create or replace function public.vendeur_order_livreur(p_order uuid)
returns table (id uuid, badge_code text, photo_path text, status public.livreur_status, zone text, vehicle_type text, plate text)
language sql stable security definer set search_path = public as $$
  select l.id, l.badge_code, l.photo_path, l.status, l.zone, l.vehicle_type, l.plate
  from public.orders o join public.livreurs l on l.id = o.livreur_id
  where o.id = p_order and o.vendeur_id = auth.uid()
$$;

-- ------------------------------------------------------------
-- Domicile
-- ------------------------------------------------------------
create table if not exists public.livreur_homes (
  livreur_id uuid primary key references public.livreurs (id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  accuracy_m int,
  declared_at timestamptz not null default now(),
  campaign_at timestamptz not null default now(),   -- début de la série de contrôles en cours
  validated_at timestamptz,
  max_spread_m int
);
alter table public.livreur_homes enable row level security;
drop policy if exists homes_read on public.livreur_homes;
create policy homes_read on public.livreur_homes for select to authenticated
  using (livreur_id = auth.uid() or public.has_role('admin', 'dispatch'));
grant select on public.livreur_homes to authenticated;

create table if not exists public.home_checks (
  id uuid primary key default gen_random_uuid(),
  livreur_id uuid not null references public.livreurs (id) on delete cascade,
  due_at timestamptz not null,
  expires_at timestamptz not null,
  status text not null default 'prevu' check (status in ('prevu', 'envoye', 'reussi', 'hors_zone', 'manque', 'annule')),
  lat double precision,
  lng double precision,
  accuracy_m int,
  distance_m int,
  answered_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists home_checks_due on public.home_checks (status, due_at);
create index if not exists home_checks_livreur on public.home_checks (livreur_id, due_at);
alter table public.home_checks enable row level security;
drop policy if exists home_checks_read on public.home_checks;
-- Le livreur ne voit pas l'heure des contrôles à venir : seulement ceux déjà ouverts ou passés.
create policy home_checks_read on public.home_checks for select to authenticated
  using (public.has_role('admin', 'dispatch') or (livreur_id = auth.uid() and due_at <= now()));
grant select on public.home_checks to authenticated;

-- Distance en mètres entre deux points (formule de haversine).
create or replace function public.geo_distance_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$$;

-- Programme un contrôle le soir du jour donné (heure d'Abidjan), à une minute tirée au hasard.
create or replace function public.home_schedule_check(p_livreur uuid, p_day date)
returns void language plpgsql security definer set search_path = public as $$
declare s public.settings; span int; t timestamptz;
begin
  select * into s from public.settings where id = 1;
  span := greatest(1, extract(epoch from (s.home_check_end - s.home_check_start))::int / 60);
  t := ((p_day + s.home_check_start) + make_interval(mins => floor(random() * span)::int)) at time zone 'Africa/Abidjan';
  insert into public.home_checks (livreur_id, due_at, expires_at)
  values (p_livreur, t, t + make_interval(mins => s.home_check_window_min));
end $$;

-- (Re)lance la campagne : annule les contrôles en attente et en programme un par soir, à partir de demain.
create or replace function public.home_start_campaign(p_livreur uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.settings; today date := (now() at time zone 'Africa/Abidjan')::date; i int;
begin
  select * into s from public.settings where id = 1;
  update public.home_checks set status = 'annule' where livreur_id = p_livreur and status in ('prevu', 'envoye');
  for i in 1..s.home_checks_required loop
    perform public.home_schedule_check(p_livreur, today + i);
  end loop;
  update public.livreurs set home_status = 'en_cours' where id = p_livreur;
  update public.livreur_homes set validated_at = null, max_spread_m = null, campaign_at = now() where livreur_id = p_livreur;
end $$;

-- Le livreur déclare (ou corrige) son domicile.
create or replace function public.livreur_set_home(p_commune text, p_quartier text, p_lat double precision, p_lng double precision, p_accuracy int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('livreur') then raise exception 'Réservé aux livreurs'; end if;
  if (select home_status from public.livreurs where id = auth.uid()) = 'a_revoir' then
    raise exception 'Votre domicile est à revoir : contactez votre coordinateur';
  end if;
  if coalesce(trim(p_commune), '') = '' or coalesce(trim(p_quartier), '') = '' then raise exception 'Indiquez votre commune et votre quartier'; end if;
  if p_lat is null or p_lng is null or p_lat not between 4 and 11 or p_lng not between -9 and -2 then
    raise exception 'Position introuvable ou hors de Côte d''Ivoire : activez la localisation et réessayez';
  end if;
  if p_accuracy is not null and p_accuracy > 150 then
    raise exception 'Position trop imprécise (± % m) : placez-vous près d''une fenêtre ou dehors, puis réessayez', p_accuracy;
  end if;
  update public.livreurs set commune = trim(p_commune), quartier = trim(p_quartier) where id = auth.uid();
  insert into public.livreur_homes (livreur_id, lat, lng, accuracy_m)
  values (auth.uid(), p_lat, p_lng, p_accuracy)
  on conflict (livreur_id) do update set lat = excluded.lat, lng = excluded.lng, accuracy_m = excluded.accuracy_m, declared_at = now();
  perform public.home_start_campaign(auth.uid());
  perform public.audit('domicile_declare', auth.uid()::text, trim(p_commune) || ' / ' || trim(p_quartier));
end $$;

-- Écart maximal (m) entre le domicile déclaré, les contrôles réussis et un point candidat.
create or replace function public.home_spread_m(p_livreur uuid, p_lat double precision default null, p_lng double precision default null)
returns int language sql stable security definer set search_path = public as $$
  with pts as (
    select lat, lng from public.livreur_homes where livreur_id = p_livreur
    union all select lat, lng from public.home_checks where livreur_id = p_livreur and status = 'reussi'
      and created_at >= (select campaign_at from public.livreur_homes where livreur_id = p_livreur)
    union all select p_lat, p_lng where p_lat is not null
  )
  select coalesce(max(public.geo_distance_m(a.lat, a.lng, b.lat, b.lng)), 0)::int from pts a, pts b
$$;

-- Contrôle ouvert en ce moment pour le livreur connecté (null s'il n'y en a pas).
create or replace function public.livreur_open_check()
returns table (id uuid, expires_at timestamptz, done int, required int)
language sql stable security definer set search_path = public as $$
  select c.id, c.expires_at,
    (select count(*)::int from public.home_checks x where x.livreur_id = auth.uid() and x.status = 'reussi'
       and x.created_at >= (select campaign_at from public.livreur_homes h where h.livreur_id = auth.uid())),
    (select home_checks_required from public.settings where settings.id = 1)
  from public.home_checks c
  where c.livreur_id = auth.uid() and c.status in ('prevu', 'envoye') and now() between c.due_at and c.expires_at
  order by c.due_at limit 1
$$;

-- Réponse du livreur à un contrôle.
create or replace function public.livreur_answer_check(p_check uuid, p_lat double precision, p_lng double precision, p_accuracy int)
returns text language plpgsql security definer set search_path = public as $$
declare c public.home_checks; s public.settings; h public.livreur_homes; d int; spread int; ok int; res text;
begin
  select * into c from public.home_checks where id = p_check for update;
  if c.id is null or c.livreur_id <> auth.uid() then raise exception 'Contrôle introuvable'; end if;
  if c.status not in ('prevu', 'envoye') or now() not between c.due_at and c.expires_at then raise exception 'Ce contrôle n''est plus ouvert'; end if;
  if p_lat is null or p_lng is null then raise exception 'Position introuvable : activez la localisation'; end if;
  if p_accuracy is not null and p_accuracy > 150 then
    raise exception 'Position trop imprécise (± % m) : placez-vous près d''une fenêtre, puis réessayez', p_accuracy;
  end if;
  select * into s from public.settings where id = 1;
  select * into h from public.livreur_homes where livreur_id = auth.uid();
  d := public.geo_distance_m(h.lat, h.lng, p_lat, p_lng)::int;
  spread := public.home_spread_m(auth.uid(), p_lat, p_lng);
  res := case when spread <= s.home_radius_m then 'reussi' else 'hors_zone' end;
  update public.home_checks set status = res, lat = p_lat, lng = p_lng, accuracy_m = p_accuracy, distance_m = d, answered_at = now() where id = p_check;
  if res = 'hors_zone' then
    update public.livreurs set home_status = 'a_revoir' where id = auth.uid();
    update public.home_checks set status = 'annule' where livreur_id = auth.uid() and status in ('prevu', 'envoye');
    perform public.audit('domicile_hors_zone', auth.uid()::text, d || ' m du domicile déclaré');
    return 'hors_zone';
  end if;
  select count(*) into ok from public.home_checks where livreur_id = auth.uid() and status = 'reussi' and created_at >= h.campaign_at;
  if ok >= s.home_checks_required and (select home_status from public.livreurs where id = auth.uid()) = 'en_cours' then
    update public.livreurs set home_status = 'valide' where id = auth.uid();
    update public.livreur_homes set validated_at = now(), max_spread_m = public.home_spread_m(auth.uid()) where livreur_id = auth.uid();
    perform public.audit('domicile_valide', auth.uid()::text, ok || ' contrôles');
    return 'valide';
  end if;
  return 'reussi';
end $$;

-- Tâche de fond : contrôles manqués (reprogrammés le lendemain ; au 3e manqué, dossier à revoir).
create or replace function public.home_tick()
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; misses int; today date := (now() at time zone 'Africa/Abidjan')::date;
begin
  for r in select * from public.home_checks where status in ('prevu', 'envoye') and expires_at < now() for update skip locked loop
    update public.home_checks set status = 'manque' where id = r.id;
    select count(*) into misses from public.home_checks where livreur_id = r.livreur_id and status = 'manque'
      and created_at >= coalesce((select campaign_at from public.livreur_homes where livreur_id = r.livreur_id), r.created_at);
    if misses >= 3 then
      update public.livreurs set home_status = 'a_revoir' where id = r.livreur_id and home_status = 'en_cours';
      update public.home_checks set status = 'annule' where livreur_id = r.livreur_id and status in ('prevu', 'envoye');
    else
      perform public.home_schedule_check(r.livreur_id, greatest(today + 1,
        (select (max(due_at) at time zone 'Africa/Abidjan')::date + 1 from public.home_checks where livreur_id = r.livreur_id and status in ('prevu', 'envoye'))));
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Équipe : relancer la vérification du domicile (ex. après un contrôle hors zone justifié).
create or replace function public.staff_restart_home(p_livreur uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin', 'dispatch') then raise exception 'Non autorisé'; end if;
  if not exists (select 1 from public.livreur_homes where livreur_id = p_livreur) then raise exception 'Domicile non déclaré'; end if;
  perform public.home_start_campaign(p_livreur);
  perform public.audit('domicile_relance', p_livreur::text);
end $$;

-- ------------------------------------------------------------
-- Validation d'un livreur : pièces complètes et domicile vérifié, sauf dérogation motivée.
-- ------------------------------------------------------------
drop function if exists public.staff_verify_livreur(uuid, public.livreur_status, text);
create or replace function public.staff_verify_livreur(p_livreur uuid, p_status public.livreur_status, p_note text, p_force boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare l public.livreurs; missing text[] := '{}'; s public.settings;
begin
  if not public.has_role('admin', 'dispatch') then raise exception 'Non autorisé'; end if;
  select * into l from public.livreurs where id = p_livreur;
  select * into s from public.settings where id = 1;
  if p_status = 'verifie' then
    if l.photo_path is null then missing := array_append(missing, 'photo'); end if;
    if l.id_doc_path is null then missing := array_append(missing, 'CNI recto'); end if;
    if l.id_back_path is null then missing := array_append(missing, 'CNI verso'); end if;
    if public.needs_license(l.vehicle_type) and l.license_path is null then missing := array_append(missing, 'permis de conduire'); end if;
    if s.require_home_check and l.home_status <> 'valide' then missing := array_append(missing, 'domicile vérifié'); end if;
    if array_length(missing, 1) > 0 then
      if not p_force then raise exception 'Validation impossible, il manque : %', array_to_string(missing, ', '); end if;
      if length(coalesce(trim(p_note), '')) < 10 then raise exception 'Dérogation : indiquez un motif précis'; end if;
      perform public.audit('livreur_verifie_derogation', p_livreur::text, array_to_string(missing, ', ') || ' — ' || p_note);
    end if;
  end if;
  update public.livreurs set status = p_status, decision_note = coalesce(p_note, ''),
    verified_at = case when p_status = 'verifie' then now() else verified_at end,
    verified_by = case when p_status = 'verifie' then auth.uid() else verified_by end,
    available = case when p_status = 'verifie' then available else false end
  where id = p_livreur;
  perform public.audit('livreur_' || p_status::text, p_livreur::text, p_note);
end $$;

-- ------------------------------------------------------------
-- Notifications sur le téléphone (Web Push)
-- ------------------------------------------------------------
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;

create table if not exists public.push_queue (
  id bigserial primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  body text not null default '',
  url text not null default '/',
  tag text not null default '',
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists push_queue_unsent on public.push_queue (sent_at) where sent_at is null;
alter table public.push_queue enable row level security;

-- Secrets de l'application (aucune politique : illisibles depuis l'application).
create table if not exists public.app_secrets (key text primary key, value text not null);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets, public.push_queue, public.push_subscriptions from anon, authenticated;

create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Non autorisé'; end if;
  if p_endpoint !~ '^https://' then raise exception 'Abonnement invalide'; end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;

create or replace function public.push_enqueue(p_user uuid, p_title text, p_body text, p_url text, p_tag text default '')
returns void language sql security definer set search_path = public as $$
  insert into public.push_queue (user_id, title, body, url, tag)
  select p_user, p_title, coalesce(p_body, ''), coalesce(p_url, '/'), coalesce(p_tag, '')
  where exists (select 1 from public.push_subscriptions where user_id = p_user)
$$;

-- Nouvelle mission proposée : notification au livreur.
create or replace function public.notify_mission() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'affectee' and new.livreur_id is not null and (old.status is distinct from 'affectee' or old.livreur_id is distinct from new.livreur_id) then
    perform public.push_enqueue(new.livreur_id, 'Nouvelle mission ' || new.ref,
      new.zone || ' · gain ' || new.livreur_amount || ' FCFA. Répondez vite dans l''application.', '/livreur/mission/' || new.id, 'mission-' || new.id);
  end if;
  return new;
end $$;
drop trigger if exists orders_notify_mission on public.orders;
create trigger orders_notify_mission after update on public.orders for each row execute function public.notify_mission();

-- Appelée chaque minute par le serveur d'envoi (route /api/push/run) avec le secret partagé :
-- ouvre les contrôles de domicile arrivés à échéance, puis renvoie les notifications à envoyer.
create or replace function public.push_due(p_secret text)
returns table (id bigint, endpoint text, p256dh text, auth text, title text, body text, url text, tag text)
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if p_secret is null or p_secret <> coalesce((select value from public.app_secrets where key = 'push_cron'), '') then
    raise exception 'Non autorisé';
  end if;
  perform public.home_tick();
  perform public.dispatch_tick_system();
  for r in select c.id, c.livreur_id, c.expires_at from public.home_checks c
           where c.status = 'prevu' and c.due_at <= now() and c.expires_at > now() for update skip locked loop
    update public.home_checks set status = 'envoye' where home_checks.id = r.id;
    insert into public.push_queue (user_id, title, body, url, tag)
    values (r.livreur_id, 'Contrôle du domicile', 'Envoyez votre position depuis chez vous avant '
      || to_char(r.expires_at at time zone 'Africa/Abidjan', 'HH24"h"MI') || '.', '/livreur/domicile', 'domicile');
  end loop;
  return query
    with q as (
      update public.push_queue set sent_at = now()
      where push_queue.id in (select push_queue.id from public.push_queue where sent_at is null and created_at > now() - interval '2 hours' order by push_queue.id limit 200)
      returning push_queue.*
    )
    select q.id, s.endpoint, s.p256dh, s.auth, q.title, q.body, q.url, q.tag
    from q join public.push_subscriptions s on s.user_id = q.user_id;
end $$;

create or replace function public.push_forget(p_secret text, p_endpoint text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_secret is null or p_secret <> coalesce((select value from public.app_secrets where key = 'push_cron'), '') then
    raise exception 'Non autorisé';
  end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
end $$;

-- Version « système » de la tâche d'affectation (sans utilisateur connecté), pour l'envoi planifié.
create or replace function public.dispatch_tick_system()
returns int language plpgsql security definer set search_path = public as $$
declare s public.settings; r record; n int := 0;
begin
  select * into s from public.settings where id = 1;
  if s.dispatch_mode = 'manuel' then return 0; end if;
  for r in select id, livreur_id from public.orders
    where status = 'affectee' and assigned_at < now() - make_interval(mins => s.offer_timeout_min) for update skip locked loop
    insert into public.dispatch_refusals (order_id, livreur_id, reason) values (r.id, r.livreur_id, 'sans réponse') on conflict do nothing;
    update public.orders set status = 'confirmee', livreur_id = null, assigned_at = null where id = r.id;
    perform public.log_event(r.id, 'proposition_expiree', 'Pas de réponse en ' || s.offer_timeout_min || ' min', 'Affectation automatique');
    n := n + 1;
  end loop;
  if s.dispatch_mode = 'auto' then
    for r in select id from public.orders where status = 'confirmee' and livreur_id is null order by confirmed_at limit 20 loop
      if public.dispatch_auto(r.id) then n := n + 1; end if;
    end loop;
  end if;
  return n;
end $$;

-- La tâche lancée par les écrans ouverts fait aussi le ménage des contrôles manqués.
create or replace function public.dispatch_tick()
returns int language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return 0; end if;
  perform public.home_tick();
  return public.dispatch_tick_system();
end $$;

-- ------------------------------------------------------------
-- Droits
-- ------------------------------------------------------------
revoke execute on function public.home_schedule_check(uuid, date), public.home_start_campaign(uuid), public.home_tick(),
  public.home_spread_m(uuid, double precision, double precision), public.push_enqueue(uuid, text, text, text, text),
  public.dispatch_tick_system() from public, anon, authenticated;
revoke execute on function public.livreur_set_docs(text, text, text, text), public.livreur_set_home(text, text, double precision, double precision, int),
  public.livreur_open_check(), public.livreur_answer_check(uuid, double precision, double precision, int), public.staff_restart_home(uuid),
  public.staff_verify_livreur(uuid, public.livreur_status, text, boolean), public.push_subscribe(text, text, text), public.dispatch_tick(), public.vendeur_order_livreur(uuid) from public, anon;
grant execute on function public.livreur_set_docs(text, text, text, text), public.livreur_set_home(text, text, double precision, double precision, int),
  public.livreur_open_check(), public.livreur_answer_check(uuid, double precision, double precision, int), public.staff_restart_home(uuid),
  public.staff_verify_livreur(uuid, public.livreur_status, text, boolean), public.push_subscribe(text, text, text), public.dispatch_tick(), public.vendeur_order_livreur(uuid) to authenticated;
-- Le serveur d'envoi appelle ces deux fonctions avec la clé publique et le secret partagé.
grant execute on function public.push_due(text), public.push_forget(text, text) to anon, authenticated;
-- LA CENTRALE — Communauté des livreurs : fil d'actualité, photos, réactions, alertes route,
-- entraide (meilleure réponse), profils, contacts, messages privés, blocage et modération.
-- À exécuter une fois dans le SQL Editor de Supabase, après 0006.
--
-- Sécurité : toutes les lectures passent par des fonctions qui ne renvoient que des champs publics
-- (jamais le téléphone, ni le quartier, ni le domicile). Les numéros de téléphone sont refusés dans
-- les publications publiques. Trois signalements masquent automatiquement une publication.

-- Les membres du forum ne lisent plus directement les profils (le téléphone y figure).
drop policy if exists profiles_forum on public.profiles;
drop policy if exists forum_read on public.forum_posts;
create policy forum_read on public.forum_posts for select to authenticated using (public.is_staff());

-- ------------------------------------------------------------
-- Tables
-- ------------------------------------------------------------
alter table public.forum_posts
  add column if not exists category text not null default 'discussion'
    check (category in ('discussion', 'entraide', 'alerte', 'bon_plan', 'annonce')),
  add column if not exists zone text not null default '',
  add column if not exists photos text[] not null default '{}' check (cardinality(photos) <= 4),
  add column if not exists expires_at timestamptz,
  add column if not exists best_answer_id uuid references public.forum_posts (id) on delete set null,
  add column if not exists deleted boolean not null default false,
  add column if not exists edited_at timestamptz;
create index if not exists forum_posts_feed on public.forum_posts (created_at desc) where parent_id is null and not deleted;

alter table public.livreurs
  add column if not exists bio text not null default '' check (length(bio) <= 280),
  add column if not exists show_in_directory boolean not null default true;

create table if not exists public.forum_reactions (
  post_id uuid not null references public.forum_posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('utile', 'bravo', 'merci', 'confirme')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id, kind)
);
create table if not exists public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  followee_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  body text not null default '' check (length(body) <= 2000),
  photo text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender_id <> recipient_id and (length(trim(body)) > 0 or photo is not null))
);
create index if not exists dm_pair on public.direct_messages (least(sender_id, recipient_id), greatest(sender_id, recipient_id), created_at desc);
create index if not exists dm_unread on public.direct_messages (recipient_id) where read_at is null;
create table if not exists public.dm_reports (
  id bigserial primary key,
  message_id uuid not null references public.direct_messages (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null default '',
  handled boolean not null default false,
  created_at timestamptz not null default now(),
  unique (message_id, reporter_id)
);
alter table public.forum_reports add column if not exists handled boolean not null default false;

alter table public.forum_reactions enable row level security;
alter table public.follows enable row level security;
alter table public.blocks enable row level security;
alter table public.direct_messages enable row level security;
alter table public.dm_reports enable row level security;
-- Aucune lecture directe : tout passe par les fonctions ci-dessous (l'équipe lit les signalements).
drop policy if exists dm_reports_staff on public.dm_reports;
create policy dm_reports_staff on public.dm_reports for select to authenticated using (public.is_staff());
grant select on public.dm_reports to authenticated;
revoke insert, update, delete on public.forum_posts, public.forum_reports, public.forum_reactions, public.follows,
  public.blocks, public.direct_messages, public.dm_reports from anon, authenticated;

-- Photos de la communauté : bucket privé, lisible par les membres seulement.
insert into storage.buckets (id, name, public) values ('communaute', 'communaute', false) on conflict (id) do nothing;
drop policy if exists communaute_upload on storage.objects;
create policy communaute_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'communaute' and (storage.foldername(name))[1] = auth.uid()::text and public.can_use_forum());
drop policy if exists communaute_read on storage.objects;
create policy communaute_read on storage.objects for select to authenticated
  using (bucket_id = 'communaute' and public.can_use_forum());

-- ------------------------------------------------------------
-- Outils
-- ------------------------------------------------------------
create or replace function public.community_member(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = p_user and p.active and p.role in ('admin', 'dispatch', 'support', 'finance'))
      or exists (select 1 from public.livreurs l join public.profiles p on p.id = l.id where l.id = p_user and l.status = 'verifie' and p.active)
$$;

create or replace function public.is_blocked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a))
$$;

-- Un numéro de téléphone (8 chiffres ou plus, espaces et points permis) dans un texte.
create or replace function public.has_phone(p text) returns boolean
language sql immutable as $$ select coalesce(p, '') ~ '(\+?\d[\s.\-]?){8,}' $$;

-- Carte publique d'un membre (jamais le téléphone ni le domicile).
create or replace function public.member_card(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'name', p.full_name,
    'staff', p.role <> 'livreur',
    'photo', l.photo_path, 'badge', l.badge_code, 'zone', l.zone)
  from public.profiles p left join public.livreurs l on l.id = p.id where p.id = p_user
$$;

create or replace function public.post_json(f public.forum_posts) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', f.id, 'parent_id', f.parent_id, 'author', public.member_card(f.author_id), 'mine', f.author_id = auth.uid(),
    'category', f.category, 'zone', f.zone, 'body', f.body, 'photos', to_jsonb(f.photos),
    'pinned', f.pinned, 'hidden', f.hidden, 'hidden_reason', f.hidden_reason,
    'created_at', f.created_at, 'edited_at', f.edited_at, 'expires_at', f.expires_at, 'best_answer_id', f.best_answer_id,
    'comments', (select count(*) from public.forum_posts c where c.parent_id = f.id and not c.deleted and not c.hidden),
    'reactions', coalesce((select jsonb_object_agg(kind, n) from (select kind, count(*) n from public.forum_reactions r where r.post_id = f.id group by kind) x), '{}'::jsonb),
    'my_reactions', coalesce((select jsonb_agg(kind) from public.forum_reactions r where r.post_id = f.id and r.user_id = auth.uid()), '[]'::jsonb))
$$;

-- ------------------------------------------------------------
-- Publications
-- ------------------------------------------------------------
create or replace function public.community_post(p_body text, p_category text default 'discussion', p_zone text default '', p_photos text[] default '{}', p_parent uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_recent int; v_parent public.forum_posts; v_cat text := coalesce(p_category, 'discussion'); me text;
begin
  if not public.can_use_forum() then raise exception 'Communauté réservée aux livreurs vérifiés'; end if;
  if coalesce(trim(p_body), '') = '' and coalesce(cardinality(p_photos), 0) = 0 then raise exception 'Message vide'; end if;
  if public.has_phone(p_body) then raise exception 'Pour votre sécurité, pas de numéro de téléphone en public : utilisez les messages privés'; end if;
  if coalesce(cardinality(p_photos), 0) > 4 then raise exception '4 photos au maximum'; end if;
  if exists (select 1 from unnest(coalesce(p_photos, '{}')) x where split_part(x, '/', 1) <> auth.uid()::text) then raise exception 'Photo invalide'; end if;
  select count(*) into v_recent from public.forum_posts where author_id = auth.uid() and created_at > now() - interval '1 minute';
  if v_recent >= 5 then raise exception 'Trop de messages en une minute, patientez un peu'; end if;
  if p_parent is not null then
    select * into v_parent from public.forum_posts where id = p_parent and parent_id is null and not hidden and not deleted;
    if v_parent.id is null then raise exception 'Publication introuvable'; end if;
    if public.is_blocked(auth.uid(), v_parent.author_id) then raise exception 'Vous ne pouvez pas répondre à ce membre'; end if;
    v_cat := v_parent.category;
  else
    if v_cat not in ('discussion', 'entraide', 'alerte', 'bon_plan', 'annonce') then raise exception 'Rubrique inconnue'; end if;
    if v_cat = 'annonce' and not public.is_staff() then raise exception 'Les annonces sont réservées à l''équipe'; end if;
    if v_cat = 'alerte' and coalesce(trim(p_zone), '') = '' then raise exception 'Indiquez la zone de l''alerte'; end if;
  end if;
  insert into public.forum_posts (author_id, parent_id, body, category, zone, photos, expires_at)
  values (auth.uid(), p_parent, left(trim(coalesce(p_body, '')), 2000), v_cat, case when p_parent is null then coalesce(trim(p_zone), '') else '' end,
          coalesce(p_photos, '{}'), case when p_parent is null and v_cat = 'alerte' then now() + interval '6 hours' end)
  returning id into v_id;
  select full_name into me from public.profiles where id = auth.uid();
  if p_parent is not null and v_parent.author_id <> auth.uid() then
    perform public.push_enqueue(v_parent.author_id, me || ' a répondu', left(trim(coalesce(p_body, 'Photo')), 120), '/livreur/communaute/' || p_parent, 'post-' || p_parent);
  elsif p_parent is null and v_cat = 'annonce' then
    insert into public.push_queue (user_id, title, body, url, tag)
    select distinct s.user_id, 'Annonce LA CENTRALE', left(trim(p_body), 140), '/livreur/communaute/' || v_id, 'annonce'
    from public.push_subscriptions s where s.user_id <> auth.uid() and public.community_member(s.user_id);
  elsif p_parent is null and v_cat = 'alerte' then
    insert into public.push_queue (user_id, title, body, url, tag)
    select distinct s.user_id, '⚠️ Alerte ' || trim(p_zone), left(trim(p_body), 140), '/livreur/communaute/' || v_id, 'alerte-' || v_id
    from public.push_subscriptions s join public.livreurs l on l.id = s.user_id
    where s.user_id <> auth.uid() and l.status = 'verifie' and l.available and l.zone = trim(p_zone) and not public.is_blocked(s.user_id, auth.uid());
  end if;
  return v_id;
end $$;

create or replace function public.community_edit(p_post uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.has_phone(p_body) then raise exception 'Pour votre sécurité, pas de numéro de téléphone en public'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Message vide'; end if;
  update public.forum_posts set body = left(trim(p_body), 2000), edited_at = now()
  where id = p_post and author_id = auth.uid() and not deleted and created_at > now() - interval '24 hours';
  if not found then raise exception 'Modification impossible (24 h maximum après publication)'; end if;
end $$;

create or replace function public.community_delete(p_post uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.forum_posts set deleted = true where id = p_post and (author_id = auth.uid() or public.is_staff());
  if not found then raise exception 'Suppression impossible'; end if;
  if public.is_staff() then perform public.audit('forum_supprime', p_post::text); end if;
end $$;

-- Fil d'actualité. p_filter : tout | contacts | zone | moi ; p_category : null ou une rubrique.
create or replace function public.community_feed(p_filter text default 'tout', p_category text default null, p_before timestamptz default null, p_limit int default 20)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare my_zone text; res jsonb;
begin
  if not public.can_use_forum() then raise exception 'Communauté réservée aux livreurs vérifiés'; end if;
  select zone into my_zone from public.livreurs where id = auth.uid();
  select coalesce(jsonb_agg(public.post_json(f) order by (f.pinned and p_before is null) desc, f.created_at desc), '[]'::jsonb) into res
  from (
    select * from public.forum_posts f
    where f.parent_id is null and not f.deleted and (not f.hidden or f.author_id = auth.uid())
      and (f.expires_at is null or f.expires_at > now() or f.pinned or p_category = 'alerte')
      and not public.is_blocked(auth.uid(), f.author_id)
      and (p_category is null or f.category = p_category)
      and (p_before is null or f.created_at < p_before)
      and case coalesce(p_filter, 'tout')
        when 'contacts' then exists (select 1 from public.follows w where w.follower_id = auth.uid() and w.followee_id = f.author_id)
        when 'zone' then f.zone = my_zone or exists (select 1 from public.livreurs l where l.id = f.author_id and l.zone = my_zone)
        when 'moi' then f.author_id = auth.uid()
        else true end
    order by (f.pinned and p_before is null) desc, f.created_at desc
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  ) f;
  return res;
end $$;

create or replace function public.community_thread(p_post uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare f public.forum_posts;
begin
  if not public.can_use_forum() then raise exception 'Communauté réservée aux livreurs vérifiés'; end if;
  select * into f from public.forum_posts where id = p_post and parent_id is null and not deleted and (not hidden or author_id = auth.uid() or public.is_staff());
  if f.id is null then raise exception 'Publication introuvable'; end if;
  return jsonb_build_object('post', public.post_json(f), 'comments', coalesce((
    select jsonb_agg(public.post_json(c) order by (c.id = f.best_answer_id) desc, c.created_at)
    from public.forum_posts c where c.parent_id = f.id and not c.deleted and (not c.hidden or c.author_id = auth.uid())
      and not public.is_blocked(auth.uid(), c.author_id)), '[]'::jsonb));
end $$;

create or replace function public.community_react(p_post uuid, p_kind text)
returns boolean language plpgsql security definer set search_path = public as $$
declare a uuid;
begin
  if not public.can_use_forum() then raise exception 'Non autorisé'; end if;
  if p_kind not in ('utile', 'bravo', 'merci', 'confirme') then raise exception 'Réaction inconnue'; end if;
  select author_id into a from public.forum_posts where id = p_post and not deleted and not hidden;
  if a is null then raise exception 'Publication introuvable'; end if;
  delete from public.forum_reactions where post_id = p_post and user_id = auth.uid() and kind = p_kind;
  if found then return false; end if;
  insert into public.forum_reactions (post_id, user_id, kind) values (p_post, auth.uid(), p_kind);
  -- Une alerte confirmée reste visible 2 h de plus.
  if p_kind = 'confirme' then
    update public.forum_posts set expires_at = greatest(expires_at, now() + interval '2 hours') where id = p_post and category = 'alerte';
  end if;
  return true;
end $$;

-- L'auteur d'une demande d'entraide choisit la meilleure réponse.
create or replace function public.community_best_answer(p_post uuid, p_comment uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a uuid;
begin
  update public.forum_posts set best_answer_id = case when best_answer_id = p_comment then null else p_comment end
  where id = p_post and author_id = auth.uid() and parent_id is null
    and exists (select 1 from public.forum_posts c where c.id = p_comment and c.parent_id = p_post)
  returning (select author_id from public.forum_posts where id = p_comment) into a;
  if not found then raise exception 'Seul l''auteur de la question peut choisir la meilleure réponse'; end if;
  if a <> auth.uid() then
    perform public.push_enqueue(a, 'Votre réponse a été choisie 🏅', 'Merci pour votre aide !', '/livreur/communaute/' || p_post, 'best-' || p_post);
  end if;
end $$;

create or replace function public.community_report(p_post uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.can_use_forum() then raise exception 'Non autorisé'; end if;
  insert into public.forum_reports (post_id, reporter_id, reason) values (p_post, auth.uid(), left(coalesce(p_reason, ''), 300))
  on conflict (post_id, reporter_id) do nothing;
  select count(*) into n from public.forum_reports where post_id = p_post and not handled;
  if n >= 3 then
    update public.forum_posts set hidden = true, hidden_reason = 'Masqué automatiquement après 3 signalements, en attente de l''équipe'
    where id = p_post and not hidden;
    if found then perform public.audit('forum_masque_auto', p_post::text, n || ' signalements'); end if;
  end if;
end $$;

-- Anciennes fonctions du forum, gardées pour compatibilité.
create or replace function public.forum_post(p_body text, p_parent uuid default null)
returns uuid language sql security definer set search_path = public as $$ select public.community_post(p_body, 'discussion', '', '{}', p_parent) $$;
create or replace function public.forum_report(p_post uuid, p_reason text)
returns void language sql security definer set search_path = public as $$ select public.community_report(p_post, p_reason) $$;

-- ------------------------------------------------------------
-- Profils, annuaire, contacts, blocage
-- ------------------------------------------------------------
create or replace function public.community_profile(p_user uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u uuid := coalesce(p_user, auth.uid()); l public.livreurs; p public.profiles; res jsonb;
begin
  if not public.can_use_forum() then raise exception 'Communauté réservée aux livreurs vérifiés'; end if;
  if not public.community_member(u) then raise exception 'Membre introuvable'; end if;
  select * into p from public.profiles where id = u;
  select * into l from public.livreurs where id = u;
  res := public.member_card(u) || jsonb_build_object(
    'me', u = auth.uid(),
    'bio', coalesce(l.bio, ''), 'vehicle', l.vehicle_type,
    'show_in_directory', coalesce(l.show_in_directory, true),
    'member_since', coalesce(l.verified_at, p.created_at),
    'level', case when l.id is not null then public.compute_livreur_score(u) ->> 'level' end,
    'deliveries', (select count(*) from public.orders o where o.livreur_id = u and o.status in ('livree', 'cloturee')),
    'modules', (select count(*) from public.training_progress t where t.livreur_id = u and t.passed),
    'posts', (select count(*) from public.forum_posts f where f.author_id = u and not f.deleted and not f.hidden),
    'helpful', (select count(*) from public.forum_reactions r join public.forum_posts f on f.id = r.post_id where f.author_id = u and r.kind in ('utile', 'merci')),
    'best_answers', (select count(*) from public.forum_posts q where q.best_answer_id in (select id from public.forum_posts c where c.author_id = u)),
    'followers', (select count(*) from public.follows where followee_id = u),
    'following', (select count(*) from public.follows where follower_id = u),
    'i_follow', exists (select 1 from public.follows where follower_id = auth.uid() and followee_id = u),
    'i_blocked', exists (select 1 from public.blocks where blocker_id = auth.uid() and blocked_id = u),
    'blocked_me', exists (select 1 from public.blocks where blocker_id = u and blocked_id = auth.uid()));
  return res;
end $$;

create or replace function public.community_directory(p_search text default '', p_zone text default '')
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_use_forum() then raise exception 'Communauté réservée aux livreurs vérifiés'; end if;
  return coalesce((
    select jsonb_agg(public.member_card(l.id) || jsonb_build_object('i_follow', exists (select 1 from public.follows w where w.follower_id = auth.uid() and w.followee_id = l.id)) order by p.full_name)
    from public.livreurs l join public.profiles p on p.id = l.id
    where l.status = 'verifie' and p.active and l.show_in_directory and l.id <> auth.uid()
      and not public.is_blocked(auth.uid(), l.id)
      and (coalesce(p_search, '') = '' or p.full_name ilike '%' || p_search || '%' or l.badge_code ilike '%' || p_search || '%')
      and (coalesce(p_zone, '') = '' or l.zone = p_zone)
    limit 100), '[]'::jsonb);
end $$;

create or replace function public.community_update_me(p_bio text, p_show boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.has_phone(p_bio) then raise exception 'Pas de numéro de téléphone dans la présentation'; end if;
  update public.livreurs set bio = left(trim(coalesce(p_bio, '')), 280), show_in_directory = coalesce(p_show, true) where id = auth.uid();
  if not found then raise exception 'Réservé aux livreurs'; end if;
end $$;

create or replace function public.community_follow(p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare me text;
begin
  if not public.can_use_forum() or not public.community_member(p_user) then raise exception 'Non autorisé'; end if;
  if p_on then
    if public.is_blocked(auth.uid(), p_user) then raise exception 'Impossible : un blocage est en place'; end if;
    insert into public.follows values (auth.uid(), p_user) on conflict do nothing;
    if found then
      select full_name into me from public.profiles where id = auth.uid();
      perform public.push_enqueue(p_user, 'Nouveau contact', me || ' vous a ajouté à ses contacts.', '/livreur/communaute/profil/' || auth.uid(), 'follow');
    end if;
  else
    delete from public.follows where follower_id = auth.uid() and followee_id = p_user;
  end if;
end $$;

create or replace function public.community_block(p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or p_user = auth.uid() then raise exception 'Non autorisé'; end if;
  if p_on then
    insert into public.blocks values (auth.uid(), p_user) on conflict do nothing;
    delete from public.follows where (follower_id = auth.uid() and followee_id = p_user) or (follower_id = p_user and followee_id = auth.uid());
  else
    delete from public.blocks where blocker_id = auth.uid() and blocked_id = p_user;
  end if;
end $$;

-- Membres les plus utiles des 7 derniers jours.
create or replace function public.community_top_helpers()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_use_forum() then raise exception 'Non autorisé'; end if;
  return coalesce((select jsonb_agg(public.member_card(author_id) || jsonb_build_object('points', pts) order by pts desc) from (
    select author_id, sum(pts)::int pts from (
      select f.author_id, case r.kind when 'utile' then 2 when 'confirme' then 2 else 1 end pts
        from public.forum_reactions r join public.forum_posts f on f.id = r.post_id
        where r.created_at > now() - interval '7 days' and r.user_id <> f.author_id and not f.deleted and not f.hidden
      union all
      select c.author_id, 5 from public.forum_posts q join public.forum_posts c on c.id = q.best_answer_id
        where c.created_at > now() - interval '7 days' and c.author_id <> q.author_id
    ) x join public.livreurs l on l.id = x.author_id
    group by author_id order by sum(pts) desc limit 5) t), '[]'::jsonb);
end $$;

-- ------------------------------------------------------------
-- Messages privés
-- ------------------------------------------------------------
create or replace function public.dm_send(p_to uuid, p_body text, p_photo text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; n int; me text;
begin
  if not public.can_use_forum() then raise exception 'Messages réservés aux livreurs vérifiés'; end if;
  if not public.community_member(p_to) or p_to = auth.uid() then raise exception 'Destinataire introuvable'; end if;
  if public.is_blocked(auth.uid(), p_to) then raise exception 'Vous ne pouvez pas écrire à ce membre'; end if;
  if coalesce(trim(p_body), '') = '' and p_photo is null then raise exception 'Message vide'; end if;
  if p_photo is not null and split_part(p_photo, '/', 1) <> auth.uid()::text then raise exception 'Photo invalide'; end if;
  select count(*) into n from public.direct_messages where sender_id = auth.uid() and created_at > now() - interval '1 minute';
  if n >= 15 then raise exception 'Trop de messages en une minute, patientez un peu'; end if;
  -- Premier contact : 3 messages au plus tant que l'autre n'a pas répondu (anti-harcèlement).
  if not exists (select 1 from public.direct_messages where sender_id = p_to and recipient_id = auth.uid())
     and (select count(*) from public.direct_messages where sender_id = auth.uid() and recipient_id = p_to) >= 3
     and not public.is_staff() then
    raise exception 'Attendez que ce membre vous réponde avant d''envoyer d''autres messages';
  end if;
  insert into public.direct_messages (sender_id, recipient_id, body, photo) values (auth.uid(), p_to, left(trim(coalesce(p_body, '')), 2000), p_photo)
  returning id into v_id;
  select full_name into me from public.profiles where id = auth.uid();
  perform public.push_enqueue(p_to, me, coalesce(nullif(left(trim(p_body), 120), ''), '📷 Photo'), '/livreur/messages/' || auth.uid(), 'dm-' || auth.uid());
  return v_id;
end $$;

create or replace function public.dm_conversations()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Non autorisé'; end if;
  return coalesce((
    select jsonb_agg(public.member_card(other) || jsonb_build_object('last', last_body, 'last_at', last_at, 'last_mine', last_mine, 'unread', unread) order by last_at desc)
    from (
      select distinct on (other) other, m.body as last_body, m.photo is not null as has_photo, m.created_at last_at, m.sender_id = auth.uid() last_mine,
        (select count(*) from public.direct_messages u where u.sender_id = other and u.recipient_id = auth.uid() and u.read_at is null) unread
      from (select *, case when sender_id = auth.uid() then recipient_id else sender_id end other
            from public.direct_messages where sender_id = auth.uid() or recipient_id = auth.uid()) m
      order by other, m.created_at desc
    ) c), '[]'::jsonb);
end $$;

create or replace function public.dm_thread(p_other uuid, p_before timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare res jsonb;
begin
  if auth.uid() is null then raise exception 'Non autorisé'; end if;
  update public.direct_messages set read_at = now() where sender_id = p_other and recipient_id = auth.uid() and read_at is null;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'mine', sender_id = auth.uid(), 'body', body, 'photo', photo, 'created_at', created_at, 'read_at', read_at) order by created_at), '[]'::jsonb)
  into res from (
    select * from public.direct_messages
    where ((sender_id = auth.uid() and recipient_id = p_other) or (sender_id = p_other and recipient_id = auth.uid()))
      and (p_before is null or created_at < p_before)
    order by created_at desc limit 100) m;
  return jsonb_build_object('other', public.member_card(p_other), 'messages', res,
    'blocked', public.is_blocked(auth.uid(), p_other), 'i_blocked', exists (select 1 from public.blocks where blocker_id = auth.uid() and blocked_id = p_other));
end $$;

create or replace function public.dm_report(p_message uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.direct_messages where id = p_message and recipient_id = auth.uid()) then raise exception 'Message introuvable'; end if;
  insert into public.dm_reports (message_id, reporter_id, reason) values (p_message, auth.uid(), left(coalesce(p_reason, ''), 300))
  on conflict (message_id, reporter_id) do nothing;
end $$;

-- Pastilles : messages non lus et réponses récentes.
create or replace function public.community_badges()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('unread_dm', (select count(*) from public.direct_messages where recipient_id = auth.uid() and read_at is null))
$$;

-- Photo d'un message privé : lisible seulement par les deux participants (l'URL est signée côté serveur de stockage).
drop policy if exists communaute_read on storage.objects;
create policy communaute_read on storage.objects for select to authenticated
  using (bucket_id = 'communaute' and public.can_use_forum()
    and ((storage.foldername(name))[2] is distinct from 'dm'
         or (storage.foldername(name))[1] = auth.uid()::text
         or exists (select 1 from public.direct_messages m where m.photo = storage.objects.name and (m.recipient_id = auth.uid() or m.sender_id = auth.uid()))
         or public.is_staff()));

-- ------------------------------------------------------------
-- Équipe : signalements
-- ------------------------------------------------------------
create or replace function public.staff_reports()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Non autorisé'; end if;
  return jsonb_build_object(
    'posts', coalesce((select jsonb_agg(public.post_json(f) || jsonb_build_object('reports', r.n, 'reasons', r.reasons) order by r.last desc)
      from (select post_id, count(*) n, jsonb_agg(reason) reasons, max(created_at) last from public.forum_reports where not handled group by post_id) r
      join public.forum_posts f on f.id = r.post_id), '[]'::jsonb),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('report_id', d.id, 'reason', d.reason, 'at', d.created_at, 'body', m.body, 'photo', m.photo,
        'from', public.member_card(m.sender_id), 'to', public.member_card(m.recipient_id)) order by d.created_at desc)
      from public.dm_reports d join public.direct_messages m on m.id = d.message_id where not d.handled), '[]'::jsonb));
end $$;

create or replace function public.staff_handle_report(p_post uuid, p_dm_report bigint, p_hide boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Non autorisé'; end if;
  if p_post is not null then
    update public.forum_reports set handled = true where post_id = p_post;
    update public.forum_posts set hidden = p_hide, hidden_reason = case when p_hide then 'Masqué par l''équipe' else '' end where id = p_post;
    perform public.audit(case when p_hide then 'forum_masque' else 'forum_retabli' end, p_post::text);
  end if;
  if p_dm_report is not null then
    update public.dm_reports set handled = true where id = p_dm_report;
    perform public.audit('message_signalement_traite', p_dm_report::text);
  end if;
end $$;

-- ------------------------------------------------------------
-- Droits
-- ------------------------------------------------------------
revoke execute on function public.community_member(uuid), public.is_blocked(uuid, uuid), public.member_card(uuid),
  public.post_json(public.forum_posts) from public, anon, authenticated;
revoke execute on function
  public.community_post(text, text, text, text[], uuid), public.community_edit(uuid, text), public.community_delete(uuid),
  public.community_feed(text, text, timestamptz, int), public.community_thread(uuid), public.community_react(uuid, text),
  public.community_best_answer(uuid, uuid), public.community_report(uuid, text), public.community_profile(uuid),
  public.community_directory(text, text), public.community_update_me(text, boolean), public.community_follow(uuid, boolean),
  public.community_block(uuid, boolean), public.community_top_helpers(), public.dm_send(uuid, text, text), public.dm_conversations(),
  public.dm_thread(uuid, timestamptz), public.dm_report(uuid, text), public.community_badges(), public.staff_reports(),
  public.staff_handle_report(uuid, bigint, boolean) from public, anon;
grant execute on function
  public.community_post(text, text, text, text[], uuid), public.community_edit(uuid, text), public.community_delete(uuid),
  public.community_feed(text, text, timestamptz, int), public.community_thread(uuid), public.community_react(uuid, text),
  public.community_best_answer(uuid, uuid), public.community_report(uuid, text), public.community_profile(uuid),
  public.community_directory(text, text), public.community_update_me(text, boolean), public.community_follow(uuid, boolean),
  public.community_block(uuid, boolean), public.community_top_helpers(), public.dm_send(uuid, text, text), public.dm_conversations(),
  public.dm_thread(uuid, timestamptz), public.dm_report(uuid, text), public.community_badges(), public.staff_reports(),
  public.staff_handle_report(uuid, bigint, boolean) to authenticated;
-- LA CENTRALE — Les publications et actions de l'équipe portent l'identité de LA CENTRALE, jamais le nom d'un agent.
-- À exécuter dans le SQL Editor de Supabase, après 0007. Peut être exécutée plusieurs fois.
-- L'agent reste connu du back-office : journal (audit_log), auteur (author_id) et historique des commandes (actor_id).

-- Nom montré aux livreurs, commerçants et clients.
create or replace function public.public_name(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when role in ('admin', 'dispatch', 'support', 'finance') then 'LA CENTRALE' else full_name end
  from public.profiles where id = p_user
$$;
revoke execute on function public.public_name(uuid) from public, anon, authenticated;

create or replace function public.member_card(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'name', public.public_name(p.id), 'staff', s.staff,
    'photo', case when not s.staff then l.photo_path end,
    'badge', case when not s.staff then l.badge_code end,
    'zone', case when not s.staff then l.zone end)
  from public.profiles p
  cross join lateral (select p.role in ('admin', 'dispatch', 'support', 'finance') as staff) s
  left join public.livreurs l on l.id = p.id where p.id = p_user
$$;

-- Historique des commandes et tickets : même règle.
create or replace function public.actor_label() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select case when public.is_staff() then 'LA CENTRALE' else full_name || ' (' || role::text || ')' end
                   from public.profiles where id = auth.uid()), 'système')
$$;
update public.order_events set actor_label = 'LA CENTRALE' where actor_label ~ '\((admin|dispatch|support|finance)\)$';
update public.tickets set opened_by_label = 'LA CENTRALE' where opened_by_label ~ '\((admin|dispatch|support|finance)\)$';

create or replace function public.community_post(p_body text, p_category text default 'discussion', p_zone text default '', p_photos text[] default '{}', p_parent uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_recent int; v_parent public.forum_posts; v_cat text := coalesce(p_category, 'discussion'); me text;
begin
  if not public.can_use_forum() then raise exception 'Communauté réservée aux livreurs vérifiés'; end if;
  if coalesce(trim(p_body), '') = '' and coalesce(cardinality(p_photos), 0) = 0 then raise exception 'Message vide'; end if;
  if public.has_phone(p_body) then raise exception 'Pour votre sécurité, pas de numéro de téléphone en public : utilisez les messages privés'; end if;
  if coalesce(cardinality(p_photos), 0) > 4 then raise exception '4 photos au maximum'; end if;
  if exists (select 1 from unnest(coalesce(p_photos, '{}')) x where split_part(x, '/', 1) <> auth.uid()::text) then raise exception 'Photo invalide'; end if;
  select count(*) into v_recent from public.forum_posts where author_id = auth.uid() and created_at > now() - interval '1 minute';
  if v_recent >= 5 then raise exception 'Trop de messages en une minute, patientez un peu'; end if;
  if p_parent is not null then
    select * into v_parent from public.forum_posts where id = p_parent and parent_id is null and not hidden and not deleted;
    if v_parent.id is null then raise exception 'Publication introuvable'; end if;
    if public.is_blocked(auth.uid(), v_parent.author_id) then raise exception 'Vous ne pouvez pas répondre à ce membre'; end if;
    v_cat := v_parent.category;
  else
    if v_cat not in ('discussion', 'entraide', 'alerte', 'bon_plan', 'annonce') then raise exception 'Rubrique inconnue'; end if;
    if v_cat = 'annonce' and not public.is_staff() then raise exception 'Les annonces sont réservées à l''équipe'; end if;
    if v_cat = 'alerte' and coalesce(trim(p_zone), '') = '' then raise exception 'Indiquez la zone de l''alerte'; end if;
  end if;
  insert into public.forum_posts (author_id, parent_id, body, category, zone, photos, expires_at)
  values (auth.uid(), p_parent, left(trim(coalesce(p_body, '')), 2000), v_cat, case when p_parent is null then coalesce(trim(p_zone), '') else '' end,
          coalesce(p_photos, '{}'), case when p_parent is null and v_cat = 'alerte' then now() + interval '6 hours' end)
  returning id into v_id;
  me := public.public_name(auth.uid());
  -- Côté équipe : le journal garde l'agent qui a publié.
  if public.is_staff() then
    perform public.audit(case when p_parent is null then 'communaute_publication' else 'communaute_reponse' end, v_id::text, left(trim(coalesce(p_body, '')), 200));
  end if;
  if p_parent is not null and v_parent.author_id <> auth.uid() then
    perform public.push_enqueue(v_parent.author_id, me || ' a répondu', left(trim(coalesce(p_body, 'Photo')), 120), '/livreur/communaute/' || p_parent, 'post-' || p_parent);
  elsif p_parent is null and v_cat = 'annonce' then
    insert into public.push_queue (user_id, title, body, url, tag)
    select distinct s.user_id, 'Annonce LA CENTRALE', left(trim(p_body), 140), '/livreur/communaute/' || v_id, 'annonce'
    from public.push_subscriptions s where s.user_id <> auth.uid() and public.community_member(s.user_id);
  elsif p_parent is null and v_cat = 'alerte' then
    insert into public.push_queue (user_id, title, body, url, tag)
    select distinct s.user_id, '⚠️ Alerte ' || trim(p_zone), left(trim(p_body), 140), '/livreur/communaute/' || v_id, 'alerte-' || v_id
    from public.push_subscriptions s join public.livreurs l on l.id = s.user_id
    where s.user_id <> auth.uid() and l.status = 'verifie' and l.available and l.zone = trim(p_zone) and not public.is_blocked(s.user_id, auth.uid());
  end if;
  return v_id;
end $$;

create or replace function public.community_follow(p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare me text;
begin
  if not public.can_use_forum() or not public.community_member(p_user) then raise exception 'Non autorisé'; end if;
  if p_on then
    if public.is_blocked(auth.uid(), p_user) then raise exception 'Impossible : un blocage est en place'; end if;
    insert into public.follows values (auth.uid(), p_user) on conflict do nothing;
    if found then
      me := public.public_name(auth.uid());
      perform public.push_enqueue(p_user, 'Nouveau contact', me || ' vous a ajouté à ses contacts.', '/livreur/communaute/profil/' || auth.uid(), 'follow');
    end if;
  else
    delete from public.follows where follower_id = auth.uid() and followee_id = p_user;
  end if;
end $$;

create or replace function public.dm_send(p_to uuid, p_body text, p_photo text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; n int; me text;
begin
  if not public.can_use_forum() then raise exception 'Messages réservés aux livreurs vérifiés'; end if;
  if not public.community_member(p_to) or p_to = auth.uid() then raise exception 'Destinataire introuvable'; end if;
  if public.is_blocked(auth.uid(), p_to) then raise exception 'Vous ne pouvez pas écrire à ce membre'; end if;
  if coalesce(trim(p_body), '') = '' and p_photo is null then raise exception 'Message vide'; end if;
  if p_photo is not null and split_part(p_photo, '/', 1) <> auth.uid()::text then raise exception 'Photo invalide'; end if;
  select count(*) into n from public.direct_messages where sender_id = auth.uid() and created_at > now() - interval '1 minute';
  if n >= 15 then raise exception 'Trop de messages en une minute, patientez un peu'; end if;
  -- Premier contact : 3 messages au plus tant que l'autre n'a pas répondu (anti-harcèlement).
  if not exists (select 1 from public.direct_messages where sender_id = p_to and recipient_id = auth.uid())
     and (select count(*) from public.direct_messages where sender_id = auth.uid() and recipient_id = p_to) >= 3
     and not public.is_staff() then
    raise exception 'Attendez que ce membre vous réponde avant d''envoyer d''autres messages';
  end if;
  insert into public.direct_messages (sender_id, recipient_id, body, photo) values (auth.uid(), p_to, left(trim(coalesce(p_body, '')), 2000), p_photo)
  returning id into v_id;
  me := public.public_name(auth.uid());
  perform public.push_enqueue(p_to, me, coalesce(nullif(left(trim(p_body), 120), ''), '📷 Photo'), '/livreur/messages/' || auth.uid(), 'dm-' || auth.uid());
  return v_id;
end $$;
commit;
