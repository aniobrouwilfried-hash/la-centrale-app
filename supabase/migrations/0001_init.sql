-- LA CENTRALE — Pilote express
-- Schéma de données, règles d'accès (RLS) et fonctions métier.
-- À exécuter une fois dans l'éditeur SQL de Supabase (ou via `supabase db push`).

-- ============================================================
-- Types
-- ============================================================
create type public.user_role as enum ('admin', 'dispatch', 'support', 'finance', 'vendeur', 'livreur');
create type public.livreur_status as enum ('en_attente', 'complement', 'verifie', 'suspendu', 'refuse');
create type public.order_status as enum (
  'en_attente_client', -- créée, lien envoyé au client
  'confirmee',         -- client a confirmé adresse et créneau
  'affectee',          -- proposée à un livreur
  'acceptee',          -- livreur a accepté
  'collectee',         -- colis remis au livreur (code collecte)
  'livree',            -- remis au client (code de remise)
  'echec',             -- tentative échouée, à replanifier
  'retournee',         -- colis rendu au vendeur
  'annulee',
  'cloturee'           -- opérations + finance soldées
);
create type public.payment_mode as enum ('prepaye', 'a_la_livraison');
create type public.payment_method as enum ('especes', 'wave', 'orange_money', 'mtn_momo', 'moov_money', 'autre');
create type public.payment_status as enum ('declare', 'reverse', 'ecart', 'valide');
create type public.ticket_priority as enum ('P1', 'P2', 'P3', 'P4');
create type public.ticket_status as enum ('ouvert', 'en_cours', 'resolu');

-- ============================================================
-- Tables
-- ============================================================
create table public.settings (
  id int primary key default 1 check (id = 1),
  commission_pct numeric not null default 15,     -- part plateforme sur les frais de livraison
  support_phone text not null default '',
  updated_at timestamptz not null default now()
);
insert into public.settings (id) values (1);

create table public.zones (
  id serial primary key,
  name text not null unique,
  base_fee int not null default 1500,  -- FCFA
  active boolean not null default true
);
insert into public.zones (name, base_fee) values
  ('Cocody', 1500), ('Angré', 1500), ('Riviera', 1500), ('Plateau', 2000), ('Marcory', 2000);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null default 'livreur',
  full_name text not null default '',
  phone text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create sequence public.badge_seq start 1001;

create table public.livreurs (
  id uuid primary key references public.profiles (id) on delete cascade,
  badge_code text not null unique default ('LC-' || lpad(nextval('public.badge_seq')::text, 6, '0')),
  status public.livreur_status not null default 'en_attente',
  vehicle_type text not null default 'moto',
  plate text not null default '',
  zone text not null default '',
  categories text[] not null default '{}',
  emergency_contact text not null default '',
  photo_path text,          -- bucket public "photos"
  id_doc_path text,         -- bucket privé "pieces"
  decision_note text not null default '',
  verified_at timestamptz,
  verified_by uuid references public.profiles (id),
  available boolean not null default false,
  capacity int not null default 3,
  created_at timestamptz not null default now()
);

create table public.vendeurs (
  id uuid primary key references public.profiles (id) on delete cascade,
  business_name text not null default '',
  pickup_address text not null default '',
  pickup_landmark text not null default '',
  zone text not null default '',
  validated boolean not null default false,
  created_at timestamptz not null default now()
);

create sequence public.order_seq start 1;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default ('CMD-' || to_char(now() at time zone 'UTC', 'YYYYMMDD') || '-' || lpad(nextval('public.order_seq')::text, 5, '0')),
  vendeur_id uuid not null references public.vendeurs (id),
  livreur_id uuid references public.livreurs (id),
  status public.order_status not null default 'en_attente_client',
  recipient_name text not null,
  recipient_phone text not null,
  address text not null default '',
  landmark text not null default '',
  lat double precision,
  lng double precision,
  zone text not null default '',
  content text not null default '',
  declared_value int not null default 0,
  delivery_fee int not null default 0,
  livreur_amount int not null default 0,
  platform_amount int not null default 0,
  payment_mode public.payment_mode not null default 'a_la_livraison',
  amount_to_collect int not null default 0,   -- article (+ frais si payés par le client) à encaisser
  slot text not null default '',
  instructions text not null default '',
  attempts int not null default 0,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  assigned_at timestamptz,
  collected_at timestamptz,
  delivered_at timestamptz,
  closed_at timestamptz,
  updated_at timestamptz not null default now()
);
create index on public.orders (vendeur_id);
create index on public.orders (livreur_id);
create index on public.orders (status);

-- Secrets d'une commande : aucune politique de lecture, accessibles uniquement via les fonctions.
create table public.order_secrets (
  order_id uuid primary key references public.orders (id) on delete cascade,
  client_token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  pickup_code text not null default lpad((floor(random() * 10000))::int::text, 4, '0'),
  delivery_code text not null default lpad((floor(random() * 10000))::int::text, 4, '0')
);

create table public.order_events (
  id bigserial primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  at timestamptz not null default now(),
  actor_id uuid references public.profiles (id),
  actor_label text not null default '',
  type text not null,
  note text not null default ''
);
create index on public.order_events (order_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  livreur_id uuid references public.livreurs (id),
  method public.payment_method not null,
  amount int not null,
  reference text not null default '',
  status public.payment_status not null default 'declare',
  declared_at timestamptz not null default now(),
  remit_reference text not null default '',
  remitted_at timestamptz,
  checked_by uuid references public.profiles (id),
  note text not null default ''
);
create index on public.payments (order_id);

create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders (id) on delete set null,
  opened_by uuid references public.profiles (id),
  opened_by_label text not null default '',
  priority public.ticket_priority not null default 'P3',
  category text not null default 'autre',
  description text not null,
  status public.ticket_status not null default 'ouvert',
  resolution text not null default '',
  assigned_to uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table public.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor_id uuid references public.profiles (id),
  action text not null,
  target text not null default '',
  detail text not null default ''
);

-- ============================================================
-- Helpers
-- ============================================================
create or replace function public.my_role() returns public.user_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin', 'dispatch', 'support', 'finance'), false)
$$;

create or replace function public.has_role(variadic roles public.user_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = any (roles), false)
$$;

create or replace function public.actor_label() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select full_name || ' (' || role::text || ')' from public.profiles where id = auth.uid()), 'système')
$$;

create or replace function public.log_event(p_order uuid, p_type text, p_note text default '', p_label text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.order_events (order_id, actor_id, actor_label, type, note)
  values (p_order, auth.uid(), coalesce(p_label, public.actor_label()), p_type, coalesce(p_note, ''));
  update public.orders set updated_at = now() where id = p_order;
end $$;

create or replace function public.audit(p_action text, p_target text, p_detail text default '')
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_id, action, target, detail) values (auth.uid(), p_action, p_target, coalesce(p_detail, ''));
$$;

-- Création automatique du profil à l'inscription.
-- Seuls les rôles « livreur » et « vendeur » sont possibles à l'inscription ; les rôles internes sont donnés par un admin.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_role public.user_role;
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  v_role := case when m->>'role' = 'vendeur' then 'vendeur'::public.user_role else 'livreur'::public.user_role end;
  insert into public.profiles (id, role, full_name, phone)
  values (new.id, v_role, coalesce(m->>'full_name', ''), coalesce(m->>'phone', new.id::text));
  if v_role = 'livreur' then
    insert into public.livreurs (id, vehicle_type, plate, zone, emergency_contact)
    values (new.id, coalesce(m->>'vehicle_type', 'moto'), coalesce(m->>'plate', ''), coalesce(m->>'zone', ''), coalesce(m->>'emergency_contact', ''));
  else
    insert into public.vendeurs (id, business_name, pickup_address, pickup_landmark, zone)
    values (new.id, coalesce(m->>'business_name', ''), coalesce(m->>'pickup_address', ''), coalesce(m->>'pickup_landmark', ''), coalesce(m->>'zone', ''));
  end if;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- RLS
-- ============================================================
alter table public.settings enable row level security;
alter table public.zones enable row level security;
alter table public.profiles enable row level security;
alter table public.livreurs enable row level security;
alter table public.vendeurs enable row level security;
alter table public.orders enable row level security;
alter table public.order_secrets enable row level security;
alter table public.order_events enable row level security;
alter table public.payments enable row level security;
alter table public.tickets enable row level security;
alter table public.audit_log enable row level security;

create policy settings_read on public.settings for select to authenticated using (true);
create policy settings_admin on public.settings for update to authenticated using (public.has_role('admin'));

create policy zones_read on public.zones for select using (true);
create policy zones_admin on public.zones for all to authenticated using (public.has_role('admin')) with check (public.has_role('admin'));

create policy profiles_self on public.profiles for select to authenticated using (id = auth.uid() or public.is_staff());
-- Les vendeurs voient le nom et le téléphone du livreur affecté à leurs commandes ; les livreurs ceux du vendeur.
create policy profiles_counterpart on public.profiles for select to authenticated using (
  exists (select 1 from public.orders o where (o.vendeur_id = auth.uid() and o.livreur_id = profiles.id)
                                         or (o.livreur_id = auth.uid() and o.vendeur_id = profiles.id))
);
create policy profiles_self_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy livreurs_read on public.livreurs for select to authenticated using (
  id = auth.uid() or public.is_staff()
  or exists (select 1 from public.orders o where o.vendeur_id = auth.uid() and o.livreur_id = livreurs.id)
);
create policy vendeurs_read on public.vendeurs for select to authenticated using (
  id = auth.uid() or public.is_staff()
  or exists (select 1 from public.orders o where o.livreur_id = auth.uid() and o.vendeur_id = vendeurs.id)
);
create policy vendeurs_self_update on public.vendeurs for update to authenticated using (id = auth.uid()) with check (id = auth.uid() and validated = (select v.validated from public.vendeurs v where v.id = auth.uid()));

create policy orders_read on public.orders for select to authenticated using (
  vendeur_id = auth.uid() or livreur_id = auth.uid() or public.is_staff()
);
create policy events_read on public.order_events for select to authenticated using (
  public.is_staff() or exists (select 1 from public.orders o where o.id = order_id and (o.vendeur_id = auth.uid() or o.livreur_id = auth.uid()))
);
create policy payments_read on public.payments for select to authenticated using (
  public.is_staff() or livreur_id = auth.uid()
  or exists (select 1 from public.orders o where o.id = order_id and o.vendeur_id = auth.uid())
);
create policy tickets_read on public.tickets for select to authenticated using (
  public.is_staff() or opened_by = auth.uid()
);
create policy audit_read on public.audit_log for select to authenticated using (public.has_role('admin'));

-- Toutes les écritures passent par les fonctions ci-dessous (security definer), qui appliquent les règles métier.

-- Le livreur ne voit pas les codes : il les reçoit du vendeur (collecte) et du client (remise).
-- Le vendeur lit le code de collecte et le lien client via vendeur_order_secrets().

-- ============================================================
-- Fonctions : livreur
-- ============================================================
create or replace function public.livreur_update_profile(p_vehicle text, p_plate text, p_zone text, p_emergency text, p_photo text, p_id_doc text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('livreur') then raise exception 'Réservé aux livreurs'; end if;
  update public.livreurs set
    vehicle_type = coalesce(p_vehicle, vehicle_type),
    plate = coalesce(p_plate, plate),
    zone = coalesce(p_zone, zone),
    emergency_contact = coalesce(p_emergency, emergency_contact),
    photo_path = coalesce(p_photo, photo_path),
    id_doc_path = coalesce(p_id_doc, id_doc_path),
    status = case when status = 'complement' then 'en_attente' else status end
  where id = auth.uid();
end $$;

create or replace function public.livreur_set_available(p_available boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.livreurs where id = auth.uid() and status = 'verifie') then
    raise exception 'Compte non vérifié : disponibilité impossible';
  end if;
  update public.livreurs set available = p_available where id = auth.uid();
end $$;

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
    update public.orders set status = 'confirmee', livreur_id = null, assigned_at = null where id = p_order;
    perform public.log_event(p_order, 'refusee', p_reason);
  end if;
end $$;

create or replace function public.livreur_pickup(p_order uuid, p_code text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.livreur_id is distinct from auth.uid() or o.status not in ('acceptee', 'echec') then raise exception 'Collecte impossible dans cet état'; end if;
  if o.status = 'acceptee' then
    if trim(p_code) <> (select pickup_code from public.order_secrets where order_id = p_order) then raise exception 'Code de collecte incorrect'; end if;
    update public.orders set status = 'collectee', collected_at = now() where id = p_order;
    perform public.log_event(p_order, 'collectee', 'Code de collecte vérifié');
  else
    -- nouvelle présentation après échec : le colis est toujours sous la garde du livreur
    update public.orders set status = 'collectee' where id = p_order;
    perform public.log_event(p_order, 'nouvelle_presentation');
  end if;
end $$;

create or replace function public.livreur_deliver(p_order uuid, p_code text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.livreur_id is distinct from auth.uid() or o.status <> 'collectee' then raise exception 'Remise impossible dans cet état'; end if;
  if trim(p_code) <> (select delivery_code from public.order_secrets where order_id = p_order) then
    raise exception 'Code de remise incorrect';
  end if;
  update public.orders set status = 'livree', delivered_at = now() where id = p_order;
  perform public.log_event(p_order, 'livree', 'Code de remise vérifié');
end $$;

create or replace function public.livreur_fail(p_order uuid, p_reason text, p_note text default '')
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.livreur_id is distinct from auth.uid() or o.status <> 'collectee' then raise exception 'Action impossible dans cet état'; end if;
  update public.orders set status = 'echec', attempts = attempts + 1 where id = p_order;
  perform public.log_event(p_order, 'echec', p_reason || case when coalesce(p_note, '') <> '' then ' — ' || p_note else '' end);
  insert into public.tickets (order_id, opened_by, opened_by_label, priority, category, description)
  values (p_order, auth.uid(), public.actor_label(), 'P3', 'echec_livraison', 'Échec de livraison : ' || p_reason || ' ' || coalesce(p_note, ''));
end $$;

create or replace function public.livreur_return(p_order uuid, p_code text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.livreur_id is distinct from auth.uid() or o.status <> 'echec' then raise exception 'Retour impossible dans cet état'; end if;
  if trim(p_code) <> (select pickup_code from public.order_secrets where order_id = p_order) then raise exception 'Code vendeur incorrect'; end if;
  update public.orders set status = 'retournee' where id = p_order;
  perform public.log_event(p_order, 'retournee', 'Colis rendu au vendeur, code vérifié');
end $$;

create or replace function public.livreur_declare_payment(p_order uuid, p_method public.payment_method, p_amount int, p_reference text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order;
  if o.livreur_id is distinct from auth.uid() or o.status not in ('livree', 'collectee') then raise exception 'Déclaration impossible'; end if;
  insert into public.payments (order_id, livreur_id, method, amount, reference)
  values (p_order, auth.uid(), p_method, p_amount, coalesce(p_reference, ''));
  perform public.log_event(p_order, 'encaissement_declare', p_amount || ' FCFA — ' || p_method::text || coalesce(' ' || nullif(p_reference, ''), ''));
end $$;

create or replace function public.livreur_remit(p_payment uuid, p_reference text)
returns void language plpgsql security definer set search_path = public as $$
declare pay public.payments;
begin
  select * into pay from public.payments where id = p_payment for update;
  if pay.livreur_id is distinct from auth.uid() or pay.status <> 'declare' then raise exception 'Reversement impossible'; end if;
  update public.payments set status = 'reverse', remit_reference = p_reference, remitted_at = now() where id = p_payment;
  perform public.log_event(pay.order_id, 'reversement_declare', p_reference);
end $$;

-- ============================================================
-- Fonctions : vendeur
-- ============================================================
create or replace function public.vendeur_create_order(
  p_recipient_name text, p_recipient_phone text, p_address text, p_landmark text, p_zone text,
  p_content text, p_declared_value int, p_payment_mode public.payment_mode, p_amount_to_collect int,
  p_slot text, p_instructions text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_fee int;
  v_pct numeric;
begin
  if not exists (select 1 from public.vendeurs where id = auth.uid() and validated) then
    raise exception 'Compte vendeur non encore validé par LA CENTRALE';
  end if;
  if coalesce(trim(p_recipient_name), '') = '' or coalesce(trim(p_recipient_phone), '') = '' then
    raise exception 'Nom et téléphone du destinataire obligatoires';
  end if;
  select base_fee into v_fee from public.zones where name = p_zone and active;
  if v_fee is null then raise exception 'Zone non desservie pendant le pilote'; end if;
  select commission_pct into v_pct from public.settings where id = 1;
  insert into public.orders (vendeur_id, recipient_name, recipient_phone, address, landmark, zone, content, declared_value,
    delivery_fee, platform_amount, livreur_amount, payment_mode, amount_to_collect, slot, instructions)
  values (auth.uid(), trim(p_recipient_name), trim(p_recipient_phone), coalesce(p_address, ''), coalesce(p_landmark, ''), p_zone,
    coalesce(p_content, ''), coalesce(p_declared_value, 0), v_fee, round(v_fee * v_pct / 100), v_fee - round(v_fee * v_pct / 100),
    p_payment_mode, case when p_payment_mode = 'prepaye' then 0 else coalesce(p_amount_to_collect, 0) end,
    coalesce(p_slot, ''), coalesce(p_instructions, ''))
  returning id into v_id;
  insert into public.order_secrets (order_id) values (v_id);
  perform public.log_event(v_id, 'creee');
  return v_id;
end $$;

create or replace function public.vendeur_order_secrets(p_order uuid)
returns table (pickup_code text, client_token text)
language sql stable security definer set search_path = public as $$
  select s.pickup_code, s.client_token from public.orders o join public.order_secrets s on s.order_id = o.id
  where o.id = p_order and (o.vendeur_id = auth.uid() or public.is_staff())
$$;

create or replace function public.vendeur_cancel(p_order uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.vendeur_id is distinct from auth.uid() and not public.is_staff() then raise exception 'Non autorisé'; end if;
  if o.status not in ('en_attente_client', 'confirmee', 'affectee', 'acceptee') then
    raise exception 'Annulation impossible après collecte : ouvrir un retour';
  end if;
  update public.orders set status = 'annulee' where id = p_order;
  perform public.log_event(p_order, 'annulee', p_reason);
end $$;

-- ============================================================
-- Fonctions : client (lien sans compte)
-- ============================================================
create or replace function public.client_get_order(p_token text)
returns table (
  ref text, status public.order_status, business_name text, recipient_name text, address text, landmark text,
  lat double precision, lng double precision, zone text, content text, payment_mode public.payment_mode,
  amount_to_collect int, slot text, instructions text, delivery_code text,
  livreur_name text, livreur_badge text, livreur_photo text, livreur_phone text, support_phone text
) language sql stable security definer set search_path = public as $$
  select o.ref, o.status, v.business_name, o.recipient_name, o.address, o.landmark, o.lat, o.lng, o.zone, o.content,
    o.payment_mode, o.amount_to_collect, o.slot, o.instructions,
    case when o.status in ('acceptee', 'collectee', 'echec') then s.delivery_code else null end,
    case when o.status in ('acceptee', 'collectee', 'echec', 'livree') then split_part(p.full_name, ' ', 1) end,
    case when o.status in ('acceptee', 'collectee', 'echec', 'livree') then l.badge_code end,
    case when o.status in ('acceptee', 'collectee', 'echec', 'livree') then l.photo_path end,
    case when o.status in ('collectee', 'echec') then p.phone end,
    (select s.support_phone from public.settings s where s.id = 1)
  from public.order_secrets s
  join public.orders o on o.id = s.order_id
  join public.vendeurs v on v.id = o.vendeur_id
  left join public.livreurs l on l.id = o.livreur_id
  left join public.profiles p on p.id = o.livreur_id
  where s.client_token = p_token and length(p_token) >= 24
    and o.created_at > now() - interval '30 days'
$$;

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
end $$;

create or replace function public.client_report(p_token text, p_description text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select o2.* into o from public.orders o2 join public.order_secrets s on s.order_id = o2.id
  where s.client_token = p_token and length(p_token) >= 24;
  if o.id is null then raise exception 'Lien invalide'; end if;
  if coalesce(trim(p_description), '') = '' then raise exception 'Merci de décrire le problème'; end if;
  insert into public.tickets (order_id, opened_by_label, priority, category, description)
  values (o.id, 'Client ' || o.recipient_name, 'P3', 'client', left(p_description, 2000));
  perform public.log_event(o.id, 'signalement_client', left(p_description, 200), 'Client');
end $$;

-- Vérification publique d'un badge (sans données personnelles au-delà du prénom et de la photo)
create or replace function public.public_badge(p_code text)
returns table (badge_code text, first_name text, photo_path text, status public.livreur_status, zone text, vehicle_type text, verified_at timestamptz)
language sql stable security definer set search_path = public as $$
  select l.badge_code, split_part(p.full_name, ' ', 1), l.photo_path, l.status, l.zone, l.vehicle_type, l.verified_at
  from public.livreurs l join public.profiles p on p.id = l.id
  where upper(l.badge_code) = upper(trim(p_code))
$$;

-- ============================================================
-- Fonctions : équipe LA CENTRALE
-- ============================================================
create or replace function public.staff_verify_livreur(p_livreur uuid, p_status public.livreur_status, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin', 'dispatch') then raise exception 'Non autorisé'; end if;
  update public.livreurs set status = p_status, decision_note = coalesce(p_note, ''),
    verified_at = case when p_status = 'verifie' then now() else verified_at end,
    verified_by = case when p_status = 'verifie' then auth.uid() else verified_by end,
    available = case when p_status = 'verifie' then available else false end
  where id = p_livreur;
  perform public.audit('livreur_' || p_status::text, p_livreur::text, p_note);
end $$;

create or replace function public.staff_validate_vendeur(p_vendeur uuid, p_validated boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin', 'dispatch') then raise exception 'Non autorisé'; end if;
  update public.vendeurs set validated = p_validated where id = p_vendeur;
  perform public.audit(case when p_validated then 'vendeur_valide' else 'vendeur_suspendu' end, p_vendeur::text);
end $$;

create or replace function public.staff_set_role(p_user uuid, p_role public.user_role, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin') then raise exception 'Réservé aux administrateurs'; end if;
  if p_user = auth.uid() and (p_role <> 'admin' or not p_active) then raise exception 'Vous ne pouvez pas retirer vos propres droits'; end if;
  update public.profiles set role = p_role, active = p_active where id = p_user;
  perform public.audit('role_' || p_role::text || case when p_active then '' else '_desactive' end, p_user::text);
end $$;

create or replace function public.staff_assign(p_order uuid, p_livreur uuid)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders; l public.livreurs;
begin
  if not public.has_role('admin', 'dispatch') then raise exception 'Non autorisé'; end if;
  select * into o from public.orders where id = p_order for update;
  if o.status not in ('confirmee', 'affectee', 'acceptee') then raise exception 'Affectation impossible dans l''état %', o.status; end if;
  select * into l from public.livreurs where id = p_livreur;
  if l.status <> 'verifie' then raise exception 'Livreur non vérifié'; end if;
  update public.orders set livreur_id = p_livreur, status = 'affectee', assigned_at = now() where id = p_order;
  perform public.log_event(p_order, 'affectee', l.badge_code);
end $$;

create or replace function public.staff_reschedule(p_order uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  if not public.is_staff() then raise exception 'Non autorisé'; end if;
  select * into o from public.orders where id = p_order for update;
  if o.status <> 'echec' then raise exception 'Seule une commande en échec peut être replanifiée'; end if;
  update public.orders set status = 'collectee' where id = p_order;
  perform public.log_event(p_order, 'replanifiee', p_note);
end $$;

create or replace function public.staff_set_status(p_order uuid, p_status public.order_status, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin') then raise exception 'Réservé aux administrateurs'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Motif obligatoire'; end if;
  update public.orders set status = p_status where id = p_order;
  perform public.log_event(p_order, 'statut_force_' || p_status::text, p_note);
  perform public.audit('statut_force', p_order::text, p_status::text || ' — ' || p_note);
end $$;

create or replace function public.finance_check_payment(p_payment uuid, p_status public.payment_status, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare pay public.payments;
begin
  if not public.has_role('admin', 'finance') then raise exception 'Non autorisé'; end if;
  select * into pay from public.payments where id = p_payment for update;
  update public.payments set status = p_status, note = coalesce(p_note, ''), checked_by = auth.uid() where id = p_payment;
  perform public.log_event(pay.order_id, 'paiement_' || p_status::text, p_note);
  perform public.audit('paiement_' || p_status::text, p_payment::text, p_note);
end $$;

create or replace function public.finance_close_order(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  if not public.has_role('admin', 'finance') then raise exception 'Non autorisé'; end if;
  select * into o from public.orders where id = p_order for update;
  if o.status not in ('livree', 'retournee', 'annulee') then raise exception 'Clôture possible seulement après livraison, retour ou annulation'; end if;
  if o.status = 'livree' and o.amount_to_collect > 0 and not exists (
    select 1 from public.payments p where p.order_id = o.id and p.status = 'valide'
  ) then raise exception 'Encaissement non validé : clôture impossible'; end if;
  update public.orders set status = 'cloturee', closed_at = now() where id = p_order;
  perform public.log_event(p_order, 'cloturee');
end $$;

create or replace function public.open_ticket(p_order uuid, p_priority public.ticket_priority, p_category text, p_description text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  if p_order is not null and not exists (
    select 1 from public.orders o where o.id = p_order and (o.vendeur_id = auth.uid() or o.livreur_id = auth.uid() or public.is_staff())
  ) then raise exception 'Commande inconnue'; end if;
  insert into public.tickets (order_id, opened_by, opened_by_label, priority, category, description)
  values (p_order, auth.uid(), public.actor_label(), p_priority, coalesce(p_category, 'autre'), p_description)
  returning id into v_id;
  if p_order is not null then perform public.log_event(p_order, 'ticket_ouvert', p_priority::text || ' ' || left(p_description, 120)); end if;
  return v_id;
end $$;

create or replace function public.staff_update_ticket(p_ticket uuid, p_status public.ticket_status, p_priority public.ticket_priority, p_resolution text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Non autorisé'; end if;
  update public.tickets set status = p_status, priority = p_priority, resolution = coalesce(p_resolution, resolution),
    assigned_to = coalesce(assigned_to, auth.uid()),
    resolved_at = case when p_status = 'resolu' then now() else null end
  where id = p_ticket;
end $$;

-- Lecture des pièces d'identité : réservé à l'équipe, chaque consultation est journalisée.
create or replace function public.staff_log_id_view(p_livreur uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin', 'dispatch') then raise exception 'Non autorisé'; end if;
  perform public.audit('consultation_piece', p_livreur::text);
end $$;

-- Indicateurs du pilote (dénominateurs explicites)
create or replace function public.staff_kpis(p_from timestamptz default now() - interval '7 days')
returns table (
  commandes_creees bigint, commandes_confirmees bigint, commandes_affectees bigint, livrees bigint,
  echecs bigint, retours bigint, annulees bigint, livreurs_verifies bigint, livreurs_disponibles bigint,
  livreurs_en_attente bigint, vendeurs_valides bigint, tickets_ouverts bigint, paiements_a_verifier bigint,
  delai_moyen_min numeric
) language sql stable security definer set search_path = public as $$
  select
    count(*) filter (where o.created_at >= p_from),
    count(*) filter (where o.created_at >= p_from and o.confirmed_at is not null),
    count(*) filter (where o.created_at >= p_from and o.assigned_at is not null),
    count(*) filter (where o.created_at >= p_from and o.delivered_at is not null),
    (select count(distinct e.order_id) from public.order_events e where e.type = 'echec' and e.at >= p_from),
    count(*) filter (where o.created_at >= p_from and o.status = 'retournee'),
    count(*) filter (where o.created_at >= p_from and o.status = 'annulee'),
    (select count(*) from public.livreurs where status = 'verifie'),
    (select count(*) from public.livreurs where status = 'verifie' and available),
    (select count(*) from public.livreurs where status = 'en_attente'),
    (select count(*) from public.vendeurs where validated),
    (select count(*) from public.tickets where status <> 'resolu'),
    (select count(*) from public.payments where status in ('declare', 'reverse')),
    round(avg(extract(epoch from (o.delivered_at - o.collected_at)) / 60) filter (where o.created_at >= p_from and o.delivered_at is not null), 0)
  from public.orders o
  where public.is_staff()
$$;

-- Droits d'exécution : tout le monde connecté, plus les fonctions publiques pour les visiteurs.
grant execute on all functions in schema public to authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on function public.client_get_order(text), public.client_confirm(text, text, text, double precision, double precision, text, text),
  public.client_report(text, text), public.public_badge(text) to anon;

-- ============================================================
-- Stockage : photos (publiques) et pièces d'identité (privées)
-- ============================================================
insert into storage.buckets (id, name, public) values ('photos', 'photos', true) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('pieces', 'pieces', false) on conflict (id) do nothing;

create policy photos_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy photos_update on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy pieces_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'pieces' and (storage.foldername(name))[1] = auth.uid()::text);
create policy pieces_read on storage.objects for select to authenticated
  using (bucket_id = 'pieces' and ((storage.foldername(name))[1] = auth.uid()::text or public.has_role('admin', 'dispatch')));
