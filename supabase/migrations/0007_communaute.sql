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
