# Moving the database from Seoul to Mumbai

Plan written 2026-12-25. Nothing here has been run.

## In short

- Supabase cannot move a project to another region. We make a **new project in Mumbai** (`ap-south-1`), copy everything, and
  point the portal at it. The Seoul project stays untouched as the way back.
- The portal itself also moves, from Seoul (`icn1`) to Mumbai (`bom1`). Both must move together: a portal in one city with its
  database in another would be slower than today.
- Do a **full rehearsal first**, on a copy, with nobody affected. Then one quiet Sunday, with a window of about two hours in which
  nobody can use the portal.
- Tally is not touched. The Tally PC sends to `www.fiscalfulcrum.in`, which does not change, and its key moves with the data.

## What it gains, and what it does not

Measured from the office network on 2026-12-25 (time to open a connection): Seoul 116 ms, Mumbai 45 ms, Hyderabad 35 ms.

- Each trip between a person's browser and the portal should be about **70 ms shorter**, so clicks and saves feel quicker.
- Reads between the portal and its database do **not** get faster: the two already sit side by side in Seoul.
- Client data would be stored in India. That is a good reason in its own right.
- Mumbai rather than Hyderabad: Vercel runs in Mumbai, and the database has to sit next to it.

## Decide first

1. **Plan.** The Supabase plan is Free: no backups by Supabase, and an idle project can be paused. The move works on Free (a second project
   is needed for a while; check the dashboard allows it). For client data I recommend Pro on the new project, for its daily backups.
   See the current price at supabase.com/pricing. Pro does not make the move simpler: its "Restore to a new project" keeps the same region.
2. **The February 2026 block.** From 24 February to about 4 March 2026 some Indian internet providers (Jio was named most) could not reach
   `supabase.co`. Signing in goes from the browser straight to `supabase.co`, so a repeat would stop sign-ins in Seoul or Mumbai alike.
   Moving neither causes nor cures this. The cure is to send sign-in through our own server: a separate, small job, best done before the move.

## Facts the copy must match

| | 2026-12-25 |
|---|---|
| Postgres | 17.11, 59 MB |
| Tables in `public` | 87 (77 before today's updates, 53,783 rows) |
| Sign-in accounts | 11, email and password only, nobody with two-step sign-in |
| Extensions in use | `pg_trgm`, `pgcrypto`, `uuid-ossp`, `pg_stat_statements`, `supabase_vault` |
| Files stored | none, in any of the five buckets |
| Realtime, edge functions, webhooks | not used by the portal |
| Rules on file storage | 2, for `tracker-files` (`2026-12-28-service-trackers.sql`) |

Take the numbers again on the day. These are only for scale.

## Part 1: rehearsal (any day, nobody affected)

1. Create the project in South Asia (Mumbai), Postgres 17. Keep its password in a password manager.
2. On one computer install the Supabase CLI and Docker Desktop (the CLI needs it), and Postgres 17's `psql`. Get both projects' **Session pooler**
   connection strings from Connect in the dashboard. Resetting the Seoul database password is safe: the portal uses keys, not that password.
3. Copy out of Seoul. This only reads. `$OLD` and `$NEW` are the two connection strings.

   ```
   supabase db dump --db-url "$OLD" -f roles.sql --role-only
   supabase db dump --db-url "$OLD" -f schema.sql
   supabase db dump --db-url "$OLD" -f data.sql --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes"
   ```

   Supabase's guide shows `--remote=` and older versions use `--db-url`; `supabase db dump --help` says which yours takes.
   `data.sql` holds client data and password hashes: keep it out of the repository, and delete it when the move is finished.
4. Copy into Mumbai, all or nothing. `replica` stops our triggers from firing on copied rows.

   ```
   psql --single-transaction --variable ON_ERROR_STOP=1 --file roles.sql --file schema.sql \
     --command "SET session_replication_role = replica" --file data.sql --dbname "$NEW"
   ```

5. Add what the copy leaves out:
   - the two storage rules on `tracker-files` (lines 129 to 134 of `2026-12-28-service-trackers.sql`), and `npm run db:create-buckets` if a bucket is missing;
   - Authentication: sign-ups off; Site URL `https://www.fiscalfulcrum.in`; redirect addresses `https://www.fiscalfulcrum.in/**` and
     `http://localhost:3000/**`; minimum password 10; reauthentication for a password change; the email wording;
   - API: highest number of rows 5000, schemas `public, graphql_public`.
6. Make a separate settings file for Mumbai (never overwrite `.env.local`) and check the copy with it:
   - every table's row count and every sequence equal Seoul's; the same number of tables, policies, functions, triggers and indexes;
   - who may do what: compare grants on tables and functions, above all functions closed to `anon` and `authenticated`;
   - `npm run db:rls-test`, `npm run db:collections-test`, `npm run test:one __tests__/db-smoke.test.ts`;
   - run the portal locally against it: sign in as an admin and as a team member with their usual passwords, open a client, tick a step, open one
     saved login (this proves `CREDENTIALS_KEY`), open the billing sheet.
7. Try the freeze from Part 2 step 2 on the Mumbai copy, and its undo.
8. Write down how long steps 3 to 6 took. That sets the real window.

Go on only if every check passes. Then empty the copy: delete that project and make a fresh one, or drop its data, so the real copy starts clean.

## Part 2: the move (a Sunday, when Tally does not sync)

Before: tell everyone the hours, and ask them to stop any running timer. Deploy nothing else that week.

1. Take our own backup of Seoul as well, table by table with counts.
2. **Freeze Seoul**, so nothing is saved there and lost. In its SQL editor:

   ```sql
   alter database postgres set default_transaction_read_only = on;
   select pg_terminate_backend(pid) from pg_stat_activity where usename in ('authenticator', 'supabase_auth_admin');
   ```

   Try to save something in the portal: it must be refused. The portal has no maintenance page, so people see errors until step 6.
3. Repeat Part 1, steps 3 to 6, on the new project. Stop if one count differs.
4. In Vercel, for Production, set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ACCESS_TOKEN` and
   `SUPABASE_PROJECT_REF` to Mumbai's. Write the old ones down first. Check that `NEXT_PUBLIC_APP_URL` is `https://www.fiscalfulcrum.in`.
   **Leave alone** `CREDENTIALS_KEY` (saved logins cannot be read without it), `CRON_SECRET` and the two `VAPID` keys (desktop notifications).
5. In `vercel.json` change `"regions": ["icn1"]` to `["bom1"]`.
6. Deploy with a **new build**. The address and the public key are written into the pages at build time, so changing the settings alone does nothing.
7. Check on the live site: sign in as both kinds of user, open a client, save a task, open a saved login, ask for a password reset and use its link,
   and see in Vercel that functions run in `bom1`. Everyone has to sign in again once; their passwords do not change.
8. On Monday watch the 10:30 Tally sync and the morning jobs, and compare the bills with Tally.

## Way back

- **Before anyone works in Mumbai:** put the old settings and `icn1` back, deploy, and undo the freeze:
  `alter database postgres reset default_transaction_read_only;`, then the same `pg_terminate_backend` line.
- **After people have worked in Mumbai:** going back would lose what they entered. Fix forward instead.
  That is why the checks in step 7 come before telling people they can start.

## Afterwards

- Keep Seoul frozen for two weeks, then take a last backup and delete it. A Free project left idle may be paused before that.
- Change `AGENTS.md` (region, project), `.env.local` on each computer, and delete `data.sql`.

## Who does what

- **Owner:** the Supabase project, plan and passwords; the Vercel settings; choosing the Sunday; the go or stop decision.
- **Claude:** the comparison checks, the settings file, the `vercel.json` change, and going through the checks with you.

Sources: Supabase, [Backup and restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore),
[Restore to a new project](https://supabase.com/docs/guides/platform/clone-project),
[Change project region](https://supabase.com/docs/guides/troubleshooting/change-project-region-eWJo5Z);
Vercel, [Configuring regions](https://vercel.com/docs/functions/configuring-functions/region);
the block, [incident record](https://www.statuswire.dev/incidents/d7cdfebe-8fd3-4ed7-b0d2-d22af35b896c).
