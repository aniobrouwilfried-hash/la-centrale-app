-- LA CENTRALE — droits d'accès de l'API.
-- Les projets Supabase récents ne donnent plus automatiquement l'accès aux tables aux rôles « anon » et « authenticated » :
-- on les accorde explicitement. Les règles RLS restent le filtre réel (chaque rôle ne voit que ses lignes).
grant usage on schema public to anon, authenticated;

-- Lecture : toutes les tables pour les utilisateurs connectés (filtrées par RLS), les zones pour tous.
grant select on all tables in schema public to authenticated;
grant select on public.zones to anon;

-- Écritures directes autorisées (les règles RLS les limitent aux administrateurs) : réglages et zones.
grant update on public.settings to authenticated;
grant insert, update on public.zones to authenticated;
grant usage on sequence public.zones_id_seq to authenticated;

-- Les secrets des commandes ne sont jamais lisibles directement.
revoke all on public.order_secrets from anon, authenticated;
