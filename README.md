# LA CENTRALE — application du pilote express

Application web (installable sur Android) qui sert les quatre espaces du pilote :

| Espace | Adresse | Pour qui |
| --- | --- | --- |
| Livreur | `/livreur` | Inscription, badge QR, missions, collecte et remise par code, gains, formation, forum |
| Commerçant | `/vendeur` | Création de commande, lien client WhatsApp, code de collecte, suivi, encaissements |
| Client | `/c/<lien>` | Confirmation d'adresse + carte + créneau, code de réception, suivi, signalement (sans compte) |
| Équipe | `/admin` | Vérification des livreurs, affectation, support, finance, forum, réglages, journal |
| Public | `/badge/<code>` | Vérification d'un badge livreur |

Technique : Next.js 16 (React, TypeScript, Tailwind) + Supabase (PostgreSQL, authentification, stockage). Toutes les règles métier (statuts, codes, droits) sont appliquées dans la base : voir `supabase/migrations/`.

## Mise en route (environ 20 minutes)

### 1. Supabase (base de données)
1. Créer un compte sur supabase.com, puis un projet (région la plus proche, par exemple Europe de l'Ouest). Noter le mot de passe de la base.
2. Dans **SQL Editor**, exécuter dans l'ordre le contenu de :
   - `supabase/migrations/0001_init.sql`
   - `supabase/migrations/0002_forum_formation.sql`
   - `supabase/migrations/0003_droits_api.sql`
   - `supabase/migrations/0004_affectation_auto.sql` (affectation semi-automatique ou automatique)
   - `supabase/migrations/0005_score_livreur.sql` (score qualité des livreurs et avis des clients)
3. Dans **Authentication → Sign In / Providers → Email** : désactiver **Confirm email** (les comptes utilisent le numéro de téléphone, aucun e-mail n'est envoyé).
4. Dans **Project Settings → API** : copier l'**URL du projet** et la clé **anon public**.

### 2. Vercel (mise en ligne)
1. Importer le dépôt GitHub dans Vercel.
2. Ajouter les variables d'environnement :
   - `NEXT_PUBLIC_SUPABASE_URL` = URL du projet Supabase
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = clé anon public
3. Déployer. Dans Supabase, **Authentication → URL Configuration**, mettre l'adresse Vercel comme **Site URL**.

### 3. Premier administrateur
1. Sur l'application, s'inscrire comme **commerçant** avec son propre numéro.
2. Dans le **SQL Editor** de Supabase, exécuter (en remplaçant le numéro) :
   ```sql
   update public.profiles set role = 'admin' where phone = '0700000000';
   delete from public.vendeurs where id = (select id from public.profiles where phone = '0700000000');
   ```
3. Se reconnecter : le back-office s'ouvre. Les autres membres de l'équipe s'inscrivent de la même façon, puis l'administrateur change leur rôle dans **Utilisateurs**.

### 4. Réglages avant le pilote
Dans **Back-office → Réglages** : téléphone du support, zones ouvertes et frais de livraison, part plateforme (15 % par défaut).

## Développement local
```bash
npm install
cp .env.example .env.local   # puis renseigner les deux variables
npm run dev
```
Tests de la base (PostgreSQL 16 local) : `supabase/tests/mock_supabase.sql` puis les migrations puis `supabase/tests/scenario.sql` (parcours complet : inscription, validation, commande, confirmation client, affectation, collecte, remise, encaissement, reversement, clôture, forum, formation).

## Choix du pilote (volontairement simples)
- Connexion par numéro + mot de passe (pas de SMS). Mot de passe oublié : l'équipe le réinitialise dans Supabase (**Authentication → Users**).
- Notifications : liens WhatsApp pré-remplis et rafraîchissement automatique des écrans (pas de SMS ni de push).
- Paiements hors plateforme (espèces ou mobile money), déclarés avec leur référence puis vérifiés par la finance.
- Affectation choisie par le dispatch, avec les livreurs classés par disponibilité, zone et charge.
- Les contenus de formation (`src/lib/formation.ts`) doivent être relus par un juriste et un formateur en sécurité routière avant diffusion.
