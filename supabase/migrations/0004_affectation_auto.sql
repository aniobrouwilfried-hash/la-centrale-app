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
