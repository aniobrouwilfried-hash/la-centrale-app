-- LA CENTRALE — remise à zéro de la base du pilote (efface TOUTES les données de l'application).
-- À utiliser si une migration a été exécutée deux fois ou interrompue, puis relancer 0001 à 0007.
drop trigger if exists on_auth_user_created on auth.users;

drop policy if exists photos_upload on storage.objects;
drop policy if exists photos_update on storage.objects;
drop policy if exists pieces_upload on storage.objects;
drop policy if exists pieces_read on storage.objects;
drop policy if exists communaute_upload on storage.objects;
drop policy if exists communaute_read on storage.objects;

drop table if exists public.dm_reports, public.direct_messages, public.blocks, public.follows, public.forum_reactions,
  public.push_queue, public.push_subscriptions, public.app_secrets, public.home_checks, public.livreur_homes,
  public.client_ratings, public.training_modules, public.dispatch_refusals, public.training_progress, public.forum_reports, public.forum_posts,
  public.audit_log, public.tickets, public.payments, public.order_events, public.order_secrets,
  public.orders, public.vendeurs, public.livreurs, public.profiles, public.zones, public.settings cascade;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f'
             and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute 'drop function if exists ' || f.sig || ' cascade';
  end loop;
end $$;

drop sequence if exists public.badge_seq, public.order_seq;
drop type if exists public.user_role, public.livreur_status, public.order_status, public.payment_mode,
  public.payment_method, public.payment_status, public.ticket_priority, public.ticket_status cascade;
