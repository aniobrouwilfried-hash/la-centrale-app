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
