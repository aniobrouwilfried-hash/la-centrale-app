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
