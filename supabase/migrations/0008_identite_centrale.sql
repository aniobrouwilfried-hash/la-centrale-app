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
