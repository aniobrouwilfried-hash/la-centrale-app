-- LA CENTRALE — Pilote express : forum des livreurs et formation.

create table public.forum_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id),
  parent_id uuid references public.forum_posts (id) on delete cascade,
  body text not null check (length(body) between 1 and 2000),
  pinned boolean not null default false,
  hidden boolean not null default false,
  hidden_reason text not null default '',
  created_at timestamptz not null default now()
);
create index on public.forum_posts (parent_id);
create index on public.forum_posts (created_at desc);

create table public.forum_reports (
  id bigserial primary key,
  post_id uuid not null references public.forum_posts (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id),
  reason text not null default '',
  created_at timestamptz not null default now(),
  unique (post_id, reporter_id)
);

create table public.training_progress (
  livreur_id uuid not null references public.livreurs (id) on delete cascade,
  module_slug text not null,
  best_score int not null default 0,
  total int not null default 0,
  passed boolean not null default false,
  attempts int not null default 0,
  completed_at timestamptz,
  primary key (livreur_id, module_slug)
);

alter table public.forum_posts enable row level security;
alter table public.forum_reports enable row level security;
alter table public.training_progress enable row level security;

-- Le forum est ouvert aux livreurs vérifiés et à l'équipe.
create or replace function public.can_use_forum() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_staff() or exists (select 1 from public.livreurs l join public.profiles p on p.id = l.id where l.id = auth.uid() and l.status = 'verifie' and p.active)
$$;

create policy forum_read on public.forum_posts for select to authenticated using (
  public.is_staff() or (public.can_use_forum() and (not hidden or author_id = auth.uid()))
);
-- Les auteurs du forum sont visibles (nom) par les membres du forum.
create policy profiles_forum on public.profiles for select to authenticated using (
  public.can_use_forum() and exists (select 1 from public.forum_posts f where f.author_id = profiles.id)
);
create policy reports_read on public.forum_reports for select to authenticated using (public.is_staff());
create policy training_read on public.training_progress for select to authenticated using (livreur_id = auth.uid() or public.is_staff());

create or replace function public.forum_post(p_body text, p_parent uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_recent int;
begin
  if not public.can_use_forum() then raise exception 'Forum réservé aux livreurs vérifiés'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Message vide'; end if;
  select count(*) into v_recent from public.forum_posts where author_id = auth.uid() and created_at > now() - interval '1 minute';
  if v_recent >= 5 then raise exception 'Trop de messages en une minute, patientez un peu'; end if;
  if p_parent is not null and not exists (select 1 from public.forum_posts where id = p_parent and parent_id is null and not hidden) then
    raise exception 'Sujet introuvable';
  end if;
  insert into public.forum_posts (author_id, parent_id, body) values (auth.uid(), p_parent, left(trim(p_body), 2000)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.forum_report(p_post uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_use_forum() then raise exception 'Non autorisé'; end if;
  insert into public.forum_reports (post_id, reporter_id, reason) values (p_post, auth.uid(), coalesce(p_reason, ''))
  on conflict (post_id, reporter_id) do nothing;
end $$;

create or replace function public.staff_moderate(p_post uuid, p_hidden boolean, p_pinned boolean, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Non autorisé'; end if;
  update public.forum_posts set hidden = p_hidden, pinned = p_pinned, hidden_reason = coalesce(p_reason, '') where id = p_post;
  perform public.audit(case when p_hidden then 'forum_masque' else 'forum_moderation' end, p_post::text, p_reason);
end $$;

-- Enregistre le résultat d'un quiz (seuil de réussite : 80 %).
create or replace function public.training_submit(p_module text, p_score int, p_total int)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_passed boolean := p_total > 0 and p_score * 100 >= p_total * 80;
begin
  if not public.has_role('livreur') then raise exception 'Réservé aux livreurs'; end if;
  if p_score < 0 or p_total <= 0 or p_score > p_total then raise exception 'Score invalide'; end if;
  insert into public.training_progress (livreur_id, module_slug, best_score, total, passed, attempts, completed_at)
  values (auth.uid(), p_module, p_score, p_total, v_passed, 1, case when v_passed then now() end)
  on conflict (livreur_id, module_slug) do update set
    best_score = greatest(training_progress.best_score, excluded.best_score),
    total = excluded.total,
    passed = training_progress.passed or excluded.passed,
    attempts = training_progress.attempts + 1,
    completed_at = coalesce(training_progress.completed_at, excluded.completed_at);
  return v_passed;
end $$;

grant execute on function public.can_use_forum(), public.forum_post(text, uuid), public.forum_report(uuid, text),
  public.staff_moderate(uuid, boolean, boolean, text), public.training_submit(text, int, int) to authenticated;
revoke execute on function public.can_use_forum(), public.forum_post(text, uuid), public.forum_report(uuid, text),
  public.staff_moderate(uuid, boolean, boolean, text), public.training_submit(text, int, int) from anon, public;
