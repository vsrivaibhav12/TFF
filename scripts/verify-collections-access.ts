/**
 * Access checks for the Tally, collections and super-admin migrations. Read-only: everything runs inside
 * one transaction that always ends in an error, so nothing is ever saved.
 *
 *   npm run db:collections-test                      checks the live database (after the migrations are applied)
 *   npm run db:collections-test -- --with-migrations applies the migrations inside the same rolled-back
 *                                                    transaction first, so they can be proven before applying
 *
 * What it proves:
 *   - an ordinary admin cannot make anyone a super admin or promote an admin; a super admin can
 *   - staff see Tally balances and bills only for clients they are assigned, and only with collections.view
 *   - only people with collections.manage can open or change cases, and only on clients they can see
 *   - attempts can be added but never edited or deleted
 *   - history, invoices and firm-wide case reads need the right capability
 */
import * as dotenv from 'dotenv';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
dotenv.config({ path: '.env.local' });

const ref = process.env.SUPABASE_PROJECT_REF;
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!ref || !token) {
  console.error('SUPABASE_PROJECT_REF and SUPABASE_ACCESS_TOKEN are required in .env.local');
  process.exit(1);
}

const MIGRATIONS = [
  '2026-11-28-tally-sync.sql',
  '2026-11-28-two-super-admins.sql',
  '2026-11-29-super-admin-guard.sql',
  '2026-11-29-capability-cleanup.sql',
  '2026-11-29-collections-bills.sql',
  '2026-11-29-collections-followups.sql',
  '2026-11-29-collections-analytics.sql',
  '2026-11-29-collections-invoices.sql',
];

const asUser = (id: string) =>
  `PERFORM set_config('request.jwt.claims', json_build_object('sub', ${id}, 'role', 'authenticated')::text, true); SET LOCAL ROLE authenticated;`;
const back = 'RESET ROLE;';

/** Run a statement as the current role and record whether it was allowed. */
const attempt = (label: string, sql: string) =>
  `BEGIN ${sql}; res := res || '${label}=allowed;'; EXCEPTION WHEN OTHERS THEN res := res || '${label}=blocked;'; END;`;
const count = (label: string, table: string) =>
  `BEGIN SELECT count(*) INTO n FROM public.${table}; res := res || '${label}=' || n || ';'; EXCEPTION WHEN OTHERS THEN res := res || '${label}=blocked;'; END;`;

const body = `
  -- Set-up as the database owner: an ordinary admin, a super admin, a team member and two clients.
  SELECT id INTO prime FROM public.users_profile WHERE role='admin' AND is_active ORDER BY is_prime_admin DESC, id LIMIT 1;
  SELECT id INTO adm FROM public.users_profile WHERE role='admin' AND is_active AND id <> prime ORDER BY id LIMIT 1;
  UPDATE public.users_profile SET is_prime_admin = true WHERE id = prime;
  UPDATE public.users_profile SET is_prime_admin = false WHERE id = adm;
  SELECT id INTO tm FROM public.users_profile WHERE role='team' AND is_active ORDER BY id LIMIT 1;
  UPDATE public.users_profile SET active_role_template_id = NULL WHERE id = tm;
  DELETE FROM public.staff_capabilities WHERE user_id = tm;
  DELETE FROM public.team_client_assignment WHERE team_user_id = tm;
  SELECT id INTO c1 FROM public.clients WHERE NOT is_deleted ORDER BY id LIMIT 1;
  SELECT id INTO c2 FROM public.clients WHERE NOT is_deleted ORDER BY id OFFSET 1 LIMIT 1;
  INSERT INTO public.team_client_assignment (team_user_id, client_id, role, assigned_from) VALUES (tm, c1, 'support', current_date);
  INSERT INTO public.tally_ledgers (guid, name, group_name, client_id) VALUES ('ZZ-A', 'Ledger A', 'Office Clients', c1), ('ZZ-B', 'Ledger B', 'Office Clients', c2), ('ZZ-C', 'Ledger C', 'Office Clients', NULL);
  INSERT INTO public.tally_bills (ledger_guid, reference, bill_date, due_date, amount) VALUES ('ZZ-A', 'R1', current_date, current_date, 100), ('ZZ-B', 'R2', current_date, current_date, 200);
  INSERT INTO public.tally_invoices (guid, ledger_guid, invoice_date, voucher_type, amount) VALUES ('ZZ-I1', 'ZZ-A', current_date, 'GST', 100);

  -- A. an ordinary admin cannot create super admins or promote anyone
  ${asUser('adm')}
  ${attempt('ordinary_admin_makes_super_admin', `UPDATE public.users_profile SET is_prime_admin = true WHERE id = adm`)}
  ${attempt('ordinary_admin_promotes', `UPDATE public.users_profile SET role = 'admin' WHERE id = tm`)}
  ${attempt('ordinary_admin_edits_profile', `UPDATE public.users_profile SET full_name = full_name WHERE id = tm`)}
  ${attempt('ordinary_admin_disables_super_admin', `UPDATE public.users_profile SET is_active = false WHERE id = prime`)}
  ${attempt('ordinary_admin_disables_team_member', `UPDATE public.users_profile SET is_active = is_active WHERE id = tm`)}
  ${back}
  ${asUser('prime')}
  ${attempt('super_admin_promotes', `UPDATE public.users_profile SET role = 'admin' WHERE id = tm`)}
  ${back}
  UPDATE public.users_profile SET role = 'team' WHERE id = tm;

  -- B. no capability: nothing
  ${asUser('tm')}
  ${count('no_capability_ledgers', 'tally_ledgers')}
  ${count('no_capability_bills', 'tally_bills')}
  ${back}

  -- C. collections.view: only the assigned client's ledger and bills
  INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'collections.view', prime);
  ${asUser('tm')}
  ${count('view_ledgers', 'tally_ledgers')}
  ${count('view_bills', 'tally_bills')}
  ${count('view_invoices', 'tally_invoices')}
  ${attempt('view_opens_case', `INSERT INTO public.collection_cases (client_id, assigned_to, created_by) VALUES (c1, tm, tm)`)}
  ${back}

  -- D. collections.manage: open and log on the assigned client only
  INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'collections.manage', prime);
  ${asUser('tm')}
  ${attempt('manage_case_assigned_client', `INSERT INTO public.collection_cases (client_id, assigned_to, created_by) VALUES (c1, tm, tm)`)}
  ${attempt('manage_case_other_client', `INSERT INTO public.collection_cases (client_id, assigned_to, created_by) VALUES (c2, tm, tm)`)}
  ${attempt('second_open_case_same_client', `INSERT INTO public.collection_cases (client_id, assigned_to, created_by) VALUES (c1, tm, tm)`)}
  ${attempt('attempt_insert', `INSERT INTO public.collection_attempts (case_id, performed_by, channel, outcome, next_follow_up_date) SELECT id, tm, 'call', 'no_answer', current_date + 3 FROM public.collection_cases WHERE client_id = c1`)}
  ${attempt('attempt_as_someone_else', `INSERT INTO public.collection_attempts (case_id, performed_by, channel, outcome) SELECT id, prime, 'call', 'no_answer' FROM public.collection_cases WHERE client_id = c1`)}
  ${attempt('attempt_update', `UPDATE public.collection_attempts SET note = 'edited'`)}
  ${attempt('attempt_delete', `DELETE FROM public.collection_attempts`)}
  ${attempt('case_amount_rewrite', `UPDATE public.collection_cases SET amount_at_open = 1 WHERE client_id = c1`)}
  ${attempt('case_move_client', `UPDATE public.collection_cases SET client_id = c2 WHERE client_id = c1`)}
  ${attempt('case_follow_up_change', `UPDATE public.collection_cases SET next_follow_up_date = current_date + 5 WHERE client_id = c1`)}
  ${attempt('case_close_without_reason', `UPDATE public.collection_cases SET status = 'closed', closed_at = now() WHERE client_id = c1`)}
  ${attempt('case_close_with_reason', `UPDATE public.collection_cases SET status = 'closed', closed_reason = 'paid', closed_at = now() WHERE client_id = c1`)}
  ${attempt('closed_case_reopen', `UPDATE public.collection_cases SET status = 'open', closed_reason = NULL, closed_at = NULL WHERE client_id = c1`)}
  ${attempt('closed_case_edit', `UPDATE public.collection_cases SET next_follow_up_date = current_date + 9 WHERE client_id = c1`)}
  ${back}
  -- the update and delete above must have changed nothing, not just raised no error
  SELECT count(*) INTO n FROM public.collection_attempts WHERE note = 'edited';
  res := res || 'attempts_edited_rows=' || n || ';';

  -- an admin cannot delete a case and take its attempt log with it
  ${asUser('prime')}
  ${attempt('admin_deletes_case_with_attempts', `DELETE FROM public.collection_cases WHERE client_id = c1`)}
  ${back}

  -- E. reports: history, invoices and every case need collections.reports
  ${asUser('tm')}
  ${attempt('history_insert', `INSERT INTO public.collections_history (as_of, owed, credit, overdue, not_due, d1_30, d31_60, d61_90, d90_plus, clients_owing, not_reconciling, open_cases) VALUES (current_date, 0,0,0,0,0,0,0,0,0,0,0)`)}
  ${count('no_reports_history', 'collections_history')}
  ${back}
  INSERT INTO public.collection_cases (client_id, assigned_to, created_by) VALUES (c2, prime, prime);
  -- from here the person holds reports only: no view, no manage, not assigned to c2
  DELETE FROM public.staff_capabilities WHERE user_id = tm AND capability IN ('collections.view', 'collections.manage');
  INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'collections.reports', prime);
  ${asUser('tm')}
  ${count('reports_cases_all_clients', 'collection_cases')}
  ${count('reports_invoices', 'tally_invoices')}
  ${count('reports_read_ledger_table', 'tally_ledgers')}
  ${count('reports_ledger_links', 'tally_ledger_links')}
  ${back}
`;

async function run(): Promise<void> {
  const withMigrations = process.argv.includes('--with-migrations');
  let migrations = '';
  if (withMigrations) {
    migrations = MIGRATIONS.map((f) => {
      const sql = readFileSync(join(process.cwd(), 'db', 'migrations', f), 'utf8');
      return sql.replace(/^\s*begin;\s*$/im, '').replace(/^\s*commit;\s*$/im, '');
    }).join('\n');
    // Nothing may ever be saved by this script.
    if (/\bcommit\b/i.test(migrations)) throw new Error('A commit survived in the migration text; refusing to run.');
  }
  const sql = `${withMigrations ? 'BEGIN;' : ''}
    ${migrations}
    DO $$ DECLARE prime uuid; adm uuid; tm uuid; c1 uuid; c2 uuid; n bigint; res text := ''; BEGIN
      ${body}
      RAISE EXCEPTION 'RESULT|%', res;
    END $$;`;

  const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  const text = await r.text();
  const m = text.match(/RESULT\|([^"\\]*)/);
  if (!m) {
    console.error('The checks did not finish. The database said:\n' + text.slice(0, 1500));
    process.exit(2);
  }
  const got = Object.fromEntries(m[1].split(';').filter(Boolean).map((p) => p.split('=') as [string, string]));

  const expected: Record<string, string> = {
    ordinary_admin_makes_super_admin: 'blocked',
    ordinary_admin_promotes: 'blocked',
    ordinary_admin_edits_profile: 'allowed',
    ordinary_admin_disables_super_admin: 'blocked',
    ordinary_admin_disables_team_member: 'allowed',
    super_admin_promotes: 'allowed',
    no_capability_ledgers: '0',
    no_capability_bills: '0',
    view_ledgers: '1',
    view_bills: '1',
    view_invoices: '0',
    view_opens_case: 'blocked',
    manage_case_assigned_client: 'allowed',
    manage_case_other_client: 'blocked',
    second_open_case_same_client: 'blocked',
    attempt_insert: 'allowed',
    attempt_as_someone_else: 'blocked',
    attempts_edited_rows: '0',
    case_amount_rewrite: 'blocked',
    case_move_client: 'blocked',
    case_follow_up_change: 'allowed',
    case_close_without_reason: 'blocked',
    case_close_with_reason: 'allowed',
    closed_case_reopen: 'blocked',
    closed_case_edit: 'blocked',
    admin_deletes_case_with_attempts: 'blocked',
    history_insert: 'blocked',
    no_reports_history: '0',
    reports_invoices: '1',
    reports_read_ledger_table: '0',
  };
  let failed = 0;
  for (const [k, want] of Object.entries(expected)) {
    const ok = got[k] === want;
    if (!ok) failed += 1;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${k}: ${got[k] ?? 'missing'} (expected ${want})`);
  }
  // Reports see every linked ledger through the narrow view (at least the two we made).
  const links = Number(got['reports_ledger_links']);
  const linksOk = Number.isFinite(links) && links >= 2;
  if (!linksOk) failed += 1;
  console.log(`${linksOk ? 'PASS' : 'FAIL'}  reports_ledger_links: ${got['reports_ledger_links'] ?? 'missing'} (expected at least 2)`);

  // Counts that depend on how many cases the live data already has: at least the two we made.
  const allCases = Number(got['reports_cases_all_clients']);
  const casesOk = Number.isFinite(allCases) && allCases >= 2;
  if (!casesOk) failed += 1;
  console.log(`${casesOk ? 'PASS' : 'FAIL'}  reports_cases_all_clients: ${got['reports_cases_all_clients'] ?? 'missing'} (expected at least 2)`);

  console.log(failed === 0 ? '\nAll access checks passed. Nothing was saved.' : `\n${failed} access check(s) failed. Nothing was saved.`);
  process.exitCode = failed === 0 ? 0 : 1;
}

run().catch((e) => { console.error(e); process.exit(2); });
