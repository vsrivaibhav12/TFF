/**
 * Access checks for the Tally, billing and collections migrations. Read-only: everything runs inside
 * one transaction that always ends in an error, so nothing is ever saved.
 *
 *   npm run db:collections-test                      checks the live database (after the migrations are applied)
 *   npm run db:collections-test -- --with-migrations applies the migrations inside the same rolled-back
 *                                                    transaction first, so they can be proven before applying
 *
 * What it proves:
 *   - an ordinary admin cannot make anyone a super admin, promote an admin, or disable one; a super admin can
 *   - receivables reach comes from grants: none, one client, one group, or all; and needs the capability
 *   - only people with collections.manage can change anything, and only for clients they are granted
 *   - case rows cannot be rewritten or reopened; attempts and events are append-only
 *   - firm-wide data (history, invoices, ledger links) is super admin only, not even other admins
 *   - billing tracking, claims and events obey the same grants (checks added with those tables)
 */
import * as dotenv from 'dotenv';
import { existsSync, readFileSync } from 'node:fs';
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
  '2026-12-01-billing-access.sql',
  '2026-12-01-billing-tracking.sql',
  '2026-12-02-cash-flow.sql',
  '2026-12-02-capability-hardening.sql',
  '2026-12-03-payroll.sql',
  '2026-12-04-payroll-adjustments.sql',
  '2026-12-05-payroll-calendar-and-leave-plans.sql',
  '2026-12-06-half-day-leave.sql',
  '2026-12-22-previous-task-assignees.sql',
  '2026-12-23-recurring-tasks.sql',
  '2026-12-24-tally-auto-sync.sql',
  '2026-12-25-task-verification.sql',
  '2026-12-26-faster-access-rules.sql',
  '2026-12-27-desktop-notifications.sql',
].filter((f) => existsSync(join(process.cwd(), 'db', 'migrations', f)));

const asUser = (id: string) =>
  `PERFORM set_config('request.jwt.claims', json_build_object('sub', ${id}, 'role', 'authenticated')::text, true); SET LOCAL ROLE authenticated;`;
const back = 'RESET ROLE;';

const autoCreate = (key: string) =>
  `PERFORM public.auto_create_deadline_tasks(ss, '${key}', 'monthly', 2098, 5, NULL, date '2098-06-11', jsonb_build_array(jsonb_build_object('client_id', c2, 'assigned_to', adm, 'title', 'ZZ auto')))`;

/** Run a statement as the current role and record whether it was allowed. */
const attempt = (label: string, sql: string) =>
  `BEGIN ${sql}; res := res || '${label}=allowed;'; EXCEPTION WHEN OTHERS THEN res := res || '${label}=blocked;'; END;`;
/** Count rows (optionally filtered) as the current role. A blocked read counts as "blocked". */
const count = (label: string, table: string, where = 'true') =>
  `BEGIN SELECT count(*) INTO n FROM public.${table} WHERE ${where}; res := res || '${label}=' || n || ';'; EXCEPTION WHEN OTHERS THEN res := res || '${label}=blocked;'; END;`;

/** Rows returned by previous_task_assignees that name the person of the latest earlier period. */
const previousPeople = (label: string) =>
  `SELECT count(*) INTO n FROM jsonb_array_elements(public.previous_task_assignees(ss, 'monthly', '2099-01', ARRAY[c2])) e WHERE (e->>'user_id')::uuid = adm AND e->>'period_key' = '2098-11'; res := res || '${label}=' || n || ';';`;

const ZZ_LEDGERS = `guid LIKE 'ZZ-%'`;
const ZZ_BILLS = `ledger_guid LIKE 'ZZ-%'`;

const body = `
  -- Set-up as the database owner: an ordinary admin, a super admin, a team member, two clients, one group.
  SELECT id INTO prime FROM public.users_profile WHERE role='admin' AND is_active ORDER BY is_prime_admin DESC, id LIMIT 1;
  SELECT id INTO adm FROM public.users_profile WHERE role='admin' AND is_active AND id <> prime ORDER BY id LIMIT 1;
  UPDATE public.users_profile SET is_prime_admin = true WHERE id = prime;
  UPDATE public.users_profile SET is_prime_admin = false WHERE id = adm;
  SELECT id INTO tm FROM public.users_profile WHERE role='team' AND is_active ORDER BY id LIMIT 1;
  UPDATE public.users_profile SET active_role_template_id = NULL WHERE id = tm;
  DELETE FROM public.staff_capabilities WHERE user_id = tm;
  DELETE FROM public.collections_access WHERE user_id = tm;
  SELECT id INTO c1 FROM public.clients WHERE NOT is_deleted ORDER BY id LIMIT 1;
  SELECT id INTO c2 FROM public.clients WHERE NOT is_deleted ORDER BY id OFFSET 1 LIMIT 1;
  DELETE FROM public.collection_attempts WHERE case_id IN (SELECT id FROM public.collection_cases WHERE client_id IN (c1, c2));
  DELETE FROM public.collection_cases WHERE client_id IN (c1, c2);
  INSERT INTO public.client_groups (name) VALUES ('ZZ test group') RETURNING id INTO gz;
  UPDATE public.clients SET group_id = NULL WHERE id = c1;
  UPDATE public.clients SET group_id = gz WHERE id = c2;
  INSERT INTO public.tally_ledgers (guid, name, group_name, client_id) VALUES ('ZZ-A', 'Ledger A', 'Office Clients', c1), ('ZZ-B', 'Ledger B', 'Office Clients', c2), ('ZZ-C', 'Ledger C', 'Office Clients', NULL);
  INSERT INTO public.tally_bills (ledger_guid, reference, bill_date, due_date, amount) VALUES ('ZZ-A', 'R1', current_date, current_date, 100), ('ZZ-B', 'R2', current_date, current_date, 200);
  INSERT INTO public.tally_invoices (guid, ledger_guid, invoice_date, voucher_type, amount) VALUES ('ZZ-I1', 'ZZ-A', current_date, 'GST', 100);
  INSERT INTO public.collections_history (as_of, owed, credit, overdue, not_due, d1_30, d31_60, d61_90, d90_plus, clients_owing, not_reconciling, open_cases) VALUES (date '2099-01-01', 0,0,0,0,0,0,0,0,0,0,0);

  -- A. an ordinary admin cannot create super admins, promote anyone, or disable a super admin
  ${asUser('adm')}
  ${attempt('ordinary_admin_makes_super_admin', `UPDATE public.users_profile SET is_prime_admin = true WHERE id = adm`)}
  ${attempt('ordinary_admin_promotes', `UPDATE public.users_profile SET role = 'admin' WHERE id = tm`)}
  ${attempt('ordinary_admin_edits_profile', `UPDATE public.users_profile SET full_name = full_name WHERE id = tm`)}
  ${attempt('ordinary_admin_disables_super_admin', `UPDATE public.users_profile SET is_active = false WHERE id = prime`)}
  ${attempt('ordinary_admin_disables_team_member', `UPDATE public.users_profile SET is_active = is_active WHERE id = tm`)}
  ${attempt('ordinary_admin_grants_access', `INSERT INTO public.collections_access (user_id, scope, granted_by) VALUES (tm, 'all', adm)`)}
  ${back}
  ${asUser('prime')}
  ${attempt('super_admin_promotes', `UPDATE public.users_profile SET role = 'admin' WHERE id = tm`)}
  ${back}
  UPDATE public.users_profile SET role = 'team' WHERE id = tm;

  -- B. firm-wide data is for the super admin only: not other admins, not staff
  ${asUser('prime')}
  ${count('super_admin_history', 'collections_history', `as_of = date '2099-01-01'`)}
  ${count('super_admin_invoices', 'tally_invoices', `guid = 'ZZ-I1'`)}
  ${count('super_admin_ledger_links', 'tally_ledger_links', ZZ_LEDGERS)}
  ${back}
  ${asUser('adm')}
  ${count('ordinary_admin_history', 'collections_history', `as_of = date '2099-01-01'`)}
  ${count('ordinary_admin_invoices', 'tally_invoices', `guid = 'ZZ-I1'`)}
  ${count('ordinary_admin_ledger_links', 'tally_ledger_links', ZZ_LEDGERS)}
  ${back}

  -- C. no capability and no grant: nothing
  ${asUser('tm')}
  ${count('no_capability_ledgers', 'tally_ledgers', ZZ_LEDGERS)}
  ${count('no_capability_bills', 'tally_bills', ZZ_BILLS)}
  ${back}

  -- D. a grant without the capability, and the capability without a grant, both give nothing
  INSERT INTO public.collections_access (user_id, scope, client_id, granted_by) VALUES (tm, 'client', c1, prime);
  ${asUser('tm')}
  ${count('grant_without_capability_ledgers', 'tally_ledgers', ZZ_LEDGERS)}
  ${back}
  DELETE FROM public.collections_access WHERE user_id = tm;
  INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'collections.view', prime);
  ${asUser('tm')}
  ${count('capability_without_grant_ledgers', 'tally_ledgers', ZZ_LEDGERS)}
  ${back}

  -- E. collections.view plus a client grant: only that client's ledger and bills
  INSERT INTO public.collections_access (user_id, scope, client_id, granted_by) VALUES (tm, 'client', c1, prime);
  ${asUser('tm')}
  ${count('client_grant_ledgers', 'tally_ledgers', ZZ_LEDGERS)}
  ${count('client_grant_bills', 'tally_bills', ZZ_BILLS)}
  ${count('view_sees_invoices', 'tally_invoices', `guid = 'ZZ-I1'`)}
  ${attempt('view_opens_case', `INSERT INTO public.collection_cases (client_id, assigned_to, created_by) VALUES (c1, tm, tm)`)}
  ${back}

  -- F. a group grant reaches clients in that group (c2), not c1
  DELETE FROM public.collections_access WHERE user_id = tm;
  INSERT INTO public.collections_access (user_id, scope, group_id, granted_by) VALUES (tm, 'group', gz, prime);
  ${asUser('tm')}
  ${count('group_grant_ledgers', 'tally_ledgers', ZZ_LEDGERS)}
  ${count('group_grant_sees_c2_bills', 'tally_bills', `${ZZ_BILLS} AND reference = 'R2'`)}
  ${count('group_grant_sees_c1_bills', 'tally_bills', `${ZZ_BILLS} AND reference = 'R1'`)}
  ${back}

  -- G. an all grant reaches every linked ledger
  DELETE FROM public.collections_access WHERE user_id = tm;
  INSERT INTO public.collections_access (user_id, scope, granted_by) VALUES (tm, 'all', prime);
  ${asUser('tm')}
  ${count('all_grant_ledgers', 'tally_ledgers', ZZ_LEDGERS)}
  ${back}

  -- H. collections.manage: change things only for granted clients
  DELETE FROM public.collections_access WHERE user_id = tm;
  INSERT INTO public.collections_access (user_id, scope, client_id, granted_by) VALUES (tm, 'client', c1, prime);
  INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'collections.manage', prime);
  ${asUser('tm')}
  ${attempt('manage_case_granted_client', `INSERT INTO public.collection_cases (client_id, assigned_to, created_by) VALUES (c1, tm, tm)`)}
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
  ${count('eligible_assignees_for_granted_client', 'collections_eligible_assignees(c1)')}
  ${count('eligible_assignees_for_other_client', 'collections_eligible_assignees(c2)')}
  ${back}
  SELECT count(*) INTO n FROM public.collection_attempts WHERE note = 'edited';
  res := res || 'attempts_edited_rows=' || n || ';';

  -- I. an admin cannot delete a case and take its attempt log with it
  ${asUser('prime')}
  ${attempt('admin_deletes_case_with_attempts', `DELETE FROM public.collection_cases WHERE client_id = c1`)}
  ${back}

  -- J. history writes: staff cannot
  ${asUser('tm')}
  ${attempt('history_insert', `INSERT INTO public.collections_history (as_of, owed, credit, overdue, not_due, d1_30, d31_60, d61_90, d90_plus, clients_owing, not_reconciling, open_cases) VALUES (date '2099-02-02', 0,0,0,0,0,0,0,0,0,0,0)`)}
  ${count('manager_reads_history', 'collections_history', `as_of = date '2099-01-01'`)}
  ${count('manager_reads_ledger_links', 'tally_ledger_links', ZZ_LEDGERS)}
  ${back}
${extraChecks()}
`;

/** Checks for the durable bills, receipts, and (added with them) the tracking tables. */
function extraChecks(): string {
  return `
  -- K. durable bills: the original amount survives a part payment, clearing is dated, staff cannot clear
  UPDATE public.tally_bills SET amount = 40 WHERE ledger_guid = 'ZZ-A' AND reference = 'R1';
  SELECT original_amount INTO n FROM public.tally_bills WHERE ledger_guid = 'ZZ-A' AND reference = 'R1';
  res := res || 'bill_original_kept=' || n || ';';
  ${asUser('tm')}
  SELECT public.tally_mark_bills_cleared('[{"ledger_guid":"ZZ-A","reference":"R1","cleared_on":"2026-11-20"}]'::jsonb) INTO n;
  res := res || 'staff_clears_bill_rows=' || n || ';';
  ${back}
  ${asUser('prime')}
  SELECT public.tally_mark_bills_cleared('[{"ledger_guid":"ZZ-A","reference":"R1","cleared_on":"2026-11-20"}]'::jsonb) INTO n;
  res := res || 'super_admin_clears_bill_rows=' || n || ';';
  ${back}
  SELECT count(*) INTO n FROM public.tally_bills WHERE ledger_guid = 'ZZ-A' AND reference = 'R1' AND status = 'cleared' AND cleared_on = date '2026-11-20';
  res := res || 'bill_cleared_with_date=' || n || ';';
  UPDATE public.tally_bills SET status = 'open', cleared_on = date '2026-01-01' WHERE ledger_guid = 'ZZ-A' AND reference = 'R1';
  SELECT count(*) INTO n FROM public.tally_bills WHERE ledger_guid = 'ZZ-A' AND reference = 'R1' AND status = 'open' AND cleared_on IS NULL;
  res := res || 'bill_reopened_clears_date=' || n || ';';

  -- L. receipts follow the same grants as bills
  INSERT INTO public.tally_receipts (guid, ledger_guid, receipt_date, amount, allocations) VALUES ('ZZ-R1', 'ZZ-A', current_date, 50, '[]'::jsonb), ('ZZ-R2', 'ZZ-B', current_date, 70, '[]'::jsonb);
  ${asUser('tm')}
  ${count('granted_client_receipts', 'tally_receipts', "guid LIKE 'ZZ-%'")}
  ${attempt('staff_writes_receipt', "INSERT INTO public.tally_receipts (guid, ledger_guid, receipt_date, amount) VALUES ('ZZ-R9', 'ZZ-A', current_date, 1)")}
  ${back}
  ${asUser('adm')}
  ${count('ordinary_admin_receipts', 'tally_receipts', "guid LIKE 'ZZ-%'")}
  ${back}

  -- M. tracking, claims and events follow the grants; claims and events cannot be rewritten
  INSERT INTO public.bill_events (ledger_guid, reference, client_id, event_type, performed_by) VALUES ('ZZ-B', 'R2', c2, 'note', prime);
  ${asUser('tm')}
  ${attempt('tracking_granted_bill', "INSERT INTO public.bill_tracking (ledger_guid, reference, client_id, assigned_to) VALUES ('ZZ-A', 'R1', c1, tm)")}
  ${attempt('tracking_other_client_bill', "INSERT INTO public.bill_tracking (ledger_guid, reference, client_id, assigned_to) VALUES ('ZZ-B', 'R2', c2, tm)")}
  ${attempt('tracking_change_client', "UPDATE public.bill_tracking SET client_id = c2 WHERE ledger_guid = 'ZZ-A'")}
  ${attempt('tracking_change_follow_up', "UPDATE public.bill_tracking SET next_follow_up_date = current_date + 3 WHERE ledger_guid = 'ZZ-A'")}
  ${attempt('claim_granted_bill', "INSERT INTO public.bill_claims (ledger_guid, reference, client_id, amount, paid_on, mode, claimed_by) VALUES ('ZZ-A', 'R1', c1, 30, current_date, 'bank', tm)")}
  ${attempt('claim_part_payment_second', "INSERT INTO public.bill_claims (ledger_guid, reference, client_id, amount, paid_on, mode, claimed_by) VALUES ('ZZ-A', 'R1', c1, 10, current_date, 'cash', tm)")}
  ${attempt('claim_as_someone_else', "INSERT INTO public.bill_claims (ledger_guid, reference, client_id, amount, paid_on, mode, claimed_by) VALUES ('ZZ-A', 'R1', c1, 5, current_date, 'cash', prime)")}
  ${attempt('claim_other_client', "INSERT INTO public.bill_claims (ledger_guid, reference, client_id, amount, paid_on, mode, claimed_by) VALUES ('ZZ-B', 'R2', c2, 5, current_date, 'cash', tm)")}
  ${attempt('claim_edit_amount', "UPDATE public.bill_claims SET amount = 99 WHERE ledger_guid = 'ZZ-A'")}
  ${attempt('claim_self_confirm', "UPDATE public.bill_claims SET status = 'confirmed' WHERE ledger_guid = 'ZZ-A' AND amount = 30")}
  ${attempt('claim_void_own', "UPDATE public.bill_claims SET status = 'void' WHERE ledger_guid = 'ZZ-A' AND amount = 10")}
  ${attempt('claim_unvoid', "UPDATE public.bill_claims SET status = 'claimed' WHERE ledger_guid = 'ZZ-A' AND amount = 10")}
  ${attempt('event_granted_bill', "INSERT INTO public.bill_events (ledger_guid, reference, client_id, event_type, performed_by, channel) VALUES ('ZZ-A', 'R1', c1, 'sent', tm, 'whatsapp')")}
  ${attempt('event_client_level_note', "INSERT INTO public.bill_events (client_id, event_type, performed_by, note) VALUES (c1, 'note', tm, 'Spoke to the owner')")}
  ${attempt('event_other_client', "INSERT INTO public.bill_events (ledger_guid, reference, client_id, event_type, performed_by) VALUES ('ZZ-B', 'R2', c2, 'follow_up', tm)")}
  ${attempt('event_as_someone_else', "INSERT INTO public.bill_events (ledger_guid, reference, client_id, event_type, performed_by) VALUES ('ZZ-A', 'R1', c1, 'follow_up', prime)")}
  -- no update or delete policy: the statements run but change nothing (checked below)
  ${attempt('event_update_runs', "UPDATE public.bill_events SET note = 'edited'")}
  ${attempt('event_delete_runs', "DELETE FROM public.bill_events")}
  ${count('reads_own_events', 'bill_events', "ledger_guid = 'ZZ-A'")}
  ${count('reads_other_client_events', 'bill_events', "ledger_guid = 'ZZ-B'")}
  ${back}
  ${asUser('prime')}
  ${attempt('super_admin_confirms_claim', "UPDATE public.bill_claims SET status = 'confirmed' WHERE ledger_guid = 'ZZ-A' AND amount = 30")}
  ${back}
  SELECT count(*) INTO n FROM public.bill_events WHERE note = 'edited';
  res := res || 'events_edited_rows=' || n || ';';
  SELECT count(*) INTO n FROM public.bill_events WHERE ledger_guid LIKE 'ZZ-%' OR note = 'Spoke to the owner';
  res := res || 'events_survive_delete=' || n || ';';

  -- T. one-click updates: the exact rows quickUpdate and undoQuick write are accepted on a granted bill only
  INSERT INTO public.bill_tracking (ledger_guid, reference, client_id) VALUES ('ZZ-B', 'R2', c2) ON CONFLICT DO NOTHING;
  ${asUser('tm')}
  ${attempt('quick_tracking', "UPDATE public.bill_tracking SET sent_on = current_date, last_follow_up_on = current_date, next_follow_up_date = current_date + 7, assigned_to = tm WHERE ledger_guid = 'ZZ-A'")}
  ${count('quick_tracking_saved', 'bill_tracking', "ledger_guid = 'ZZ-A' AND sent_on = current_date AND assigned_to = tm")}
  ${attempt('quick_sent_event', "INSERT INTO public.bill_events (ledger_guid, reference, client_id, event_type, occurred_on, performed_by, channel, outcome, note, promise_date, promise_amount, claim_id, data) VALUES ('ZZ-A', 'R1', c1, 'sent', current_date, tm, 'whatsapp', NULL, NULL, NULL, NULL, NULL, '{\"quick\":\"sent\",\"before\":{\"sentOn\":null,\"lastFollowUpOn\":null,\"nextFollowUpDate\":null,\"assignedTo\":null}}'::jsonb)")}
  ${attempt('quick_follow_up_event', "INSERT INTO public.bill_events (ledger_guid, reference, client_id, event_type, occurred_on, performed_by, channel, outcome, note, promise_date, promise_amount, claim_id, data) VALUES ('ZZ-A', 'R1', c1, 'follow_up', current_date, tm, 'other', 'other', NULL, NULL, NULL, NULL, '{\"quick\":\"followed_up\",\"before\":{\"sentOn\":null,\"lastFollowUpOn\":null,\"nextFollowUpDate\":null,\"assignedTo\":null}}'::jsonb)")}
  ${attempt('quick_undo_tracking', "UPDATE public.bill_tracking SET sent_on = NULL, last_follow_up_on = NULL, next_follow_up_date = NULL, assigned_to = NULL WHERE ledger_guid = 'ZZ-A'")}
  ${count('quick_undo_saved', 'bill_tracking', "ledger_guid = 'ZZ-A' AND sent_on IS NULL AND next_follow_up_date IS NULL AND assigned_to IS NULL")}
  ${attempt('quick_undo_event', "INSERT INTO public.bill_events (ledger_guid, reference, client_id, event_type, occurred_on, performed_by, channel, outcome, note, promise_date, promise_amount, claim_id, data) VALUES ('ZZ-A', 'R1', c1, 'note', current_date, tm, NULL, NULL, NULL, NULL, NULL, NULL, '{\"undo\":\"sent\"}'::jsonb)")}
  ${attempt('quick_other_client_event', "INSERT INTO public.bill_events (ledger_guid, reference, client_id, event_type, occurred_on, performed_by, channel, outcome, note, promise_date, promise_amount, claim_id, data) VALUES ('ZZ-B', 'R2', c2, 'sent', current_date, tm, 'whatsapp', NULL, NULL, NULL, NULL, NULL, '{\"quick\":\"sent\"}'::jsonb)")}
  ${attempt('quick_other_client_tracking_runs', "UPDATE public.bill_tracking SET sent_on = current_date WHERE ledger_guid = 'ZZ-B'")}
  ${back}
  SELECT count(*) INTO n FROM public.bill_tracking WHERE ledger_guid = 'ZZ-B' AND sent_on IS NOT NULL;
  res := res || 'quick_other_client_tracking_rows=' || n || ';';
  DELETE FROM public.bill_events WHERE ledger_guid = 'ZZ-A' AND (data ? 'quick' OR data ? 'undo');
  DELETE FROM public.bill_tracking WHERE ledger_guid = 'ZZ-B';

  -- O. cash flow data is for a super admin only
  INSERT INTO public.tally_cash_accounts (guid, name, kind, balance) VALUES ('ZZ-BANK', 'ZZ bank', 'bank', 1000);
  INSERT INTO public.tally_monthly_outflows (month, amount) VALUES ('2099-01', 500);
  ${asUser('prime')}
  ${count('super_admin_cash_accounts', 'tally_cash_accounts', "guid = 'ZZ-BANK'")}
  ${count('super_admin_outflows', 'tally_monthly_outflows', "month = '2099-01'")}
  ${attempt('super_admin_writes_cash', "INSERT INTO public.tally_cash_accounts (guid, name, kind, balance) VALUES ('ZZ-BANK2', 'x', 'cash', 1)")}
  ${back}
  ${asUser('adm')}
  ${count('ordinary_admin_cash_accounts', 'tally_cash_accounts', "guid = 'ZZ-BANK'")}
  ${count('ordinary_admin_outflows', 'tally_monthly_outflows', "month = '2099-01'")}
  ${attempt('ordinary_admin_writes_cash', "INSERT INTO public.tally_cash_accounts (guid, name, kind, balance) VALUES ('ZZ-BANK3', 'x', 'cash', 1)")}
  ${back}
  ${asUser('tm')}
  ${count('staff_cash_accounts', 'tally_cash_accounts', "guid = 'ZZ-BANK'")}
  ${back}

  -- R. payroll is for a super admin only: not an ordinary admin, not a team member holding every capability
  INSERT INTO public.payroll_profiles (user_id, monthly_pay) VALUES (tm, 12345) ON CONFLICT (user_id) DO UPDATE SET monthly_pay = 12345;
  INSERT INTO public.payroll_runs (user_id, month, net, snapshot) VALUES (tm, '2099-01', 1, '{}'::jsonb);
  ${asUser('prime')}
  ${count('super_admin_payroll_profiles', 'payroll_profiles', 'user_id = tm')}
  ${count('super_admin_payroll_runs', 'payroll_runs', "month = '2099-01'")}
  ${count('super_admin_payroll_settings', 'payroll_settings', 'true')}
  ${back}
  ${asUser('adm')}
  ${count('ordinary_admin_payroll_profiles', 'payroll_profiles', 'user_id = tm')}
  ${count('ordinary_admin_payroll_runs', 'payroll_runs', "month = '2099-01'")}
  ${attempt('ordinary_admin_writes_payroll', 'INSERT INTO public.payroll_profiles (user_id, monthly_pay) VALUES (adm, 1)')}
  ${back}
  ${asUser('tm')}
  ${count('staff_payroll_profiles', 'payroll_profiles', 'user_id = tm')}
  ${count('staff_payroll_settings', 'payroll_settings', 'true')}
  ${count('staff_reads_own_payslip', 'payroll_runs', "month = '2099-01'")}
  ${attempt('staff_writes_own_payslip', "INSERT INTO public.payroll_runs (user_id, month, net, snapshot) VALUES (tm, '2099-03', 999999, '{}'::jsonb)")}
  ${back}
  INSERT INTO public.payroll_adjustments (user_id, month, label, kind, amount) VALUES (tm, '2099-01', 'x', 'addition', 5);
  ${asUser('prime')}
  ${count('super_admin_payroll_adjustments', 'payroll_adjustments', "month = '2099-01'")}
  ${back}
  ${asUser('adm')}
  ${count('ordinary_admin_payroll_adjustments', 'payroll_adjustments', "month = '2099-01'")}
  ${back}
  ${asUser('tm')}
  ${count('staff_payroll_adjustments', 'payroll_adjustments', "month = '2099-01'")}
  ${attempt('staff_writes_adjustment', "INSERT INTO public.payroll_adjustments (user_id, month, label, kind, amount) VALUES (tm, '2099-02', 'y', 'addition', 5)")}
  ${back}
  INSERT INTO public.payroll_leave_plans (name, monthly_allowance) VALUES ('ZZ plan', 1.5);
  ${asUser('prime')}
  ${count('super_admin_leave_plans', 'payroll_leave_plans', "name = 'ZZ plan'")}
  ${attempt('super_admin_assigns_plan', "UPDATE public.payroll_profiles SET leave_plan_id = (SELECT id FROM public.payroll_leave_plans WHERE name = 'ZZ plan') WHERE user_id = tm")}
  ${back}
  ${asUser('adm')}
  ${count('ordinary_admin_leave_plans', 'payroll_leave_plans', "name = 'ZZ plan'")}
  ${attempt('ordinary_admin_writes_plan', "INSERT INTO public.payroll_leave_plans (name) VALUES ('ZZ plan 2')")}
  ${back}
  ${asUser('tm')}
  ${count('staff_leave_plans', 'payroll_leave_plans', "name = 'ZZ plan'")}
  ${attempt('staff_writes_plan', "INSERT INTO public.payroll_leave_plans (name) VALUES ('ZZ plan 3')")}
  ${back}

  -- P. capability hardening: attendance is private unless the capability is held, and a team member cannot manage staff or grants
  INSERT INTO public.attendance_logs (user_id, attendance_date) VALUES (prime, date '2099-01-01');
  INSERT INTO public.attendance_logs (user_id, attendance_date) VALUES (tm, date '2099-01-01');
  ${asUser('tm')}
  ${count('team_reads_others_attendance', 'attendance_logs', "attendance_date = date '2099-01-01' AND user_id = (SELECT id FROM public.users_profile WHERE role = 'admin' AND is_prime_admin LIMIT 1)")}
  ${count('team_reads_own_attendance', 'attendance_logs', "attendance_date = date '2099-01-01' AND user_id = (SELECT auth.uid())")}
  ${back}
  INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'attendance.view_all', prime);
  ${asUser('tm')}
  ${count('view_all_reads_attendance', 'attendance_logs', "attendance_date = date '2099-01-01' AND user_id = (SELECT id FROM public.users_profile WHERE role = 'admin' AND is_prime_admin LIMIT 1)")}
  ${back}
  ${asUser('adm')}
  ${count('admin_reads_attendance', 'attendance_logs', "attendance_date = date '2099-01-01'")}
  ${back}
  INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'staff.manage', prime), (tm, 'staff.grant_capabilities', prime);
  ${asUser('tm')}
  ${attempt('team_deactivates_user', "UPDATE public.users_profile SET is_active = false WHERE id = adm")}
  ${attempt('team_grants_capability', "INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'compliance.generate_tasks', tm)")}
  ${back}
  SELECT count(*) INTO n FROM public.users_profile WHERE id = adm AND is_active;
  res := res || 'admin_still_active=' || n || ';';
  SELECT count(*) INTO n FROM public.staff_capabilities WHERE user_id = tm AND capability = 'compliance.generate_tasks';
  res := res || 'self_grant_rows=' || n || ';';
  DELETE FROM public.staff_capabilities WHERE user_id = tm AND capability IN ('staff.manage', 'staff.grant_capabilities', 'attendance.view_all');

  -- Q. tasks: only tasks.view reads every task; other task capabilities, co-assignment and client assignment still reach their own
  DELETE FROM public.team_client_assignment WHERE team_user_id = tm;
  INSERT INTO public.tasks (client_id, title) VALUES (c2, 'ZZ task other');
  INSERT INTO public.tasks (client_id, title) VALUES (c2, 'ZZ task co-assigned');
  INSERT INTO public.task_assignees (task_id, user_id, role) SELECT id, tm, 'assignee' FROM public.tasks WHERE title = 'ZZ task co-assigned';
  INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'tasks.edit', prime), (tm, 'tasks.assign', prime), (tm, 'tasks.create', prime), (tm, 'tasks.complete', prime);
  ${asUser('tm')}
  ${count('edit_caps_read_other_task', 'tasks', "title = 'ZZ task other'")}
  ${count('co_assignee_reads_task', 'tasks', "title = 'ZZ task co-assigned'")}
  ${back}
  INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'tasks.view', prime);
  ${asUser('tm')}
  ${count('view_cap_reads_other_task', 'tasks', "title = 'ZZ task other'")}
  ${back}
  DELETE FROM public.staff_capabilities WHERE user_id = tm AND capability LIKE 'tasks.%';

  -- S. last period's person: only for clients the caller may create tasks for; a deleted task and a later period never count
  SELECT id INTO ss FROM public.sub_services WHERE NOT is_deleted ORDER BY id LIMIT 1;
  INSERT INTO public.tasks (client_id, sub_service_id, title, assigned_to, period_type, period_key) VALUES
    (c2, ss, 'ZZ prev 1', prime, 'monthly', '2098-10'), (c2, ss, 'ZZ prev 2', adm, 'monthly', '2098-11'), (c2, ss, 'ZZ prev later', prime, 'monthly', '2099-01');
  INSERT INTO public.tasks (client_id, sub_service_id, title, assigned_to, period_type, period_key, is_deleted) VALUES (c2, ss, 'ZZ prev deleted', prime, 'monthly', '2098-12', true);
  ${asUser('tm')}
  ${previousPeople('previous_without_access')}
  ${back}
  INSERT INTO public.team_client_assignment (team_user_id, client_id, assigned_from) VALUES (tm, c2, current_date);
  ${asUser('tm')}
  ${previousPeople('previous_assigned_client')}
  ${back}
  DELETE FROM public.team_client_assignment WHERE team_user_id = tm;
  INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'compliance.generate_tasks', prime);
  ${asUser('tm')}
  ${previousPeople('previous_with_capability')}
  ${back}
  DELETE FROM public.staff_capabilities WHERE user_id = tm AND capability = 'compliance.generate_tasks';
  SET LOCAL ROLE anon;
  BEGIN PERFORM public.previous_task_assignees(ss, 'monthly', '2099-01', ARRAY[c2]); res := res || 'previous_signed_out=allowed;'; EXCEPTION WHEN OTHERS THEN res := res || 'previous_signed_out=blocked;'; END;
  ${back}

  -- W. notifications for somebody else, and desktop addresses
  ${asUser('tm')}
  ${attempt('notify_other', "INSERT INTO public.notifications (user_id, notification_type, title, message) VALUES (adm, 'other', 'ZZ', 'ZZ')")}
  ${back}
  IF to_regclass('public.push_subscriptions') IS NULL THEN
    res := res || 'push_save=not_applied;push_own_seen=not_applied;push_direct_write=not_applied;push_moves_to_next_person=not_applied;push_other_seen=not_applied;push_targets_new=not_applied;push_targets_old=not_applied;push_targets_server=not_applied;push_signed_out=not_applied;';
  ELSE
    DECLARE nid uuid := gen_random_uuid(); oldn uuid := gen_random_uuid(); BEGIN
      ${asUser('tm')}
      ${attempt('push_save', "PERFORM public.save_push_subscription('https://fcm.googleapis.com/zz', 'k', 'a')")}
      ${count('push_own_seen', 'push_subscriptions', "endpoint LIKE '%/zz'")}
      ${attempt('push_direct_write', "INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (adm, 'https://fcm.googleapis.com/zz2', 'k', 'a')")}
      ${back}
      ${asUser('adm')}
      PERFORM public.save_push_subscription('https://fcm.googleapis.com/zz', 'k', 'a');
      ${count('push_moves_to_next_person', 'push_subscriptions', "endpoint LIKE '%/zz'")}
      ${back}
      INSERT INTO public.notifications (id, user_id, notification_type, title, message) VALUES (nid, adm, 'other', 'ZZ', 'ZZ');
      INSERT INTO public.notifications (id, user_id, notification_type, title, message, created_at) VALUES (oldn, adm, 'other', 'ZZ', 'ZZ', now() - interval '1 day');
      ${asUser('tm')}
      ${count('push_other_seen', 'push_subscriptions', "endpoint LIKE '%/zz'")}
      SELECT count(*) INTO n FROM public.push_targets(ARRAY[nid]) t WHERE t.endpoint LIKE '%/zz'; res := res || 'push_targets_new=' || n || ';';
      SELECT count(*) INTO n FROM public.push_targets(ARRAY[oldn]); res := res || 'push_targets_old=' || n || ';';
      ${back}
      PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
      SET LOCAL ROLE service_role;
      SELECT count(*) INTO n FROM public.push_targets(ARRAY[nid]) t WHERE t.endpoint LIKE '%/zz'; res := res || 'push_targets_server=' || n || ';';
      ${back}
      SET LOCAL ROLE anon;
      ${attempt('push_signed_out', 'PERFORM * FROM public.push_targets(ARRAY[nid])')}
      ${back}
    END;
  END IF;

  -- V. checking finished tasks: needs the access, and never on your own work
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'guard_task_verification') THEN
    res := res || 'check_no_access=not_applied;check_own=not_applied;check_skip=not_applied;check_other=not_applied;check_send_back=not_applied;check_old_closed=not_applied;';
  ELSE
    DECLARE tk uuid; ok text := 'UPDATE public.tasks SET verification_status = ''verified'', is_verified = true WHERE id = '; BEGIN
      SELECT count(*) INTO n FROM public.tasks WHERE status = 'completed' AND verification_status = 'pending' AND completed_date < date '2026-12-22';
      res := res || 'check_old_closed=' || n || ';';
      INSERT INTO public.tasks (client_id, sub_service_id, title, status, priority, assigned_to, due_date, verification_status)
      VALUES (c2, ss, 'ZZ check', 'completed', 'medium', tm, date '2099-01-01', 'pending') RETURNING id INTO tk;
      DELETE FROM public.staff_capabilities WHERE user_id = tm AND capability = 'verify_tasks';
      INSERT INTO public.staff_capabilities (user_id, capability, granted_by, revoked_at) VALUES (tm, 'verify_tasks', prime, now());
      ${asUser('tm')}
      BEGIN EXECUTE ok || quote_literal(tk); GET DIAGNOSTICS n = ROW_COUNT; res := res || 'check_no_access=' || CASE WHEN n = 0 THEN 'blocked' ELSE 'allowed' END || ';'; EXCEPTION WHEN OTHERS THEN res := res || 'check_no_access=blocked;'; END;
      ${back}
      UPDATE public.staff_capabilities SET revoked_at = NULL WHERE user_id = tm AND capability = 'verify_tasks';
      DELETE FROM public.staff_capabilities WHERE user_id = tm AND capability = 'tasks.view';
      INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'tasks.view', prime); -- the access it needs
      ${asUser('tm')}
      BEGIN EXECUTE ok || quote_literal(tk); res := res || 'check_own=allowed;'; EXCEPTION WHEN OTHERS THEN res := res || 'check_own=blocked;'; END;
      BEGIN UPDATE public.tasks SET verification_status = 'not_required' WHERE id = tk; res := res || 'check_skip=allowed;'; EXCEPTION WHEN OTHERS THEN res := res || 'check_skip=blocked;'; END;
      ${back}
      UPDATE public.tasks SET assigned_to = adm WHERE id = tk;
      ${asUser('tm')}
      BEGIN
        UPDATE public.tasks SET status = 'in_progress', verification_status = 'not_required' WHERE id = tk;
        INSERT INTO public.task_activity (task_id, action, field_name, new_value, changed_by) VALUES (tk, 'task_verified', 'verification_status', 'rejected', tm);
        INSERT INTO public.task_notes (task_id, note_text, created_by) VALUES (tk, 'ZZ', tm);
        SELECT count(*) INTO n FROM public.tasks WHERE id = tk AND status = 'in_progress';
        res := res || 'check_send_back=' || n || ';';
      EXCEPTION WHEN OTHERS THEN res := res || 'check_send_back=' || translate(sqlerrm, ';"', ', ') || ';'; END;
      ${back}
      UPDATE public.tasks SET status = 'completed', verification_status = 'pending' WHERE id = tk;
      ${asUser('tm')}
      BEGIN EXECUTE ok || quote_literal(tk); GET DIAGNOSTICS n = ROW_COUNT; res := res || 'check_other=' || n || ';'; EXCEPTION WHEN OTHERS THEN res := res || 'check_other=blocked;'; END;
      ${back}
      DELETE FROM public.staff_capabilities WHERE user_id = tm AND capability IN ('verify_tasks', 'tasks.view');
    END;
  END IF;

  -- T. recurring tasks: only the server may run them, only for a service switched on, and a deleted task never comes back
  IF to_regprocedure('public.auto_create_deadline_tasks(uuid,text,text,integer,integer,integer,date,jsonb)') IS NULL THEN
    res := res || 'auto_as_admin=not_applied;auto_switched_off=not_applied;auto_created=not_applied;auto_second_run=not_applied;auto_deleted_stays=not_applied;auto_team_switch=not_applied;auto_same_steps=not_applied;auto_fifty_quick=not_applied;auto_fifty_made=not_applied;auto_fifty_steps=not_applied;';
  ELSE
    INSERT INTO public.client_sub_services (client_id, sub_service_id) SELECT c2, ss WHERE NOT EXISTS (SELECT 1 FROM public.client_sub_services WHERE client_id = c2 AND sub_service_id = ss);
    UPDATE public.client_sub_services SET is_active = true WHERE client_id = c2 AND sub_service_id = ss;
    UPDATE public.sub_services SET is_active = true, auto_create = false WHERE id = ss;
    ${asUser('adm')}
    ${attempt('auto_as_admin', autoCreate('2098-05'))}
    ${back}
    SET LOCAL ROLE service_role;
    ${attempt('auto_switched_off', autoCreate('2098-05'))}
    ${back}
    ${asUser('tm')}
    UPDATE public.sub_services SET auto_create = true WHERE id = ss;
    GET DIAGNOSTICS n = ROW_COUNT;
    res := res || 'auto_team_switch=' || n || ';';
    ${back}
    UPDATE public.sub_services SET auto_create = true WHERE id = ss;
    SET LOCAL ROLE service_role;
    ${autoCreate('2098-05')};
    ${autoCreate('2098-05')};
    ${back}
    SELECT count(*) INTO n FROM public.tasks WHERE client_id = c2 AND sub_service_id = ss AND period_key = '2098-05';
    res := res || 'auto_second_run=' || n || ';';
    SELECT count(*) INTO n FROM public.tasks t JOIN public.task_activity a ON a.task_id = t.id WHERE t.client_id = c2 AND t.sub_service_id = ss AND t.period_key = '2098-05' AND t.assigned_to = adm AND a.changed_by IS NULL;
    res := res || 'auto_created=' || n || ';';
    SELECT count(*) INTO n FROM public.task_steps st JOIN public.tasks t ON t.id = st.task_id WHERE t.client_id = c2 AND t.sub_service_id = ss AND t.period_key = '2098-05';
    res := res || 'auto_same_steps=' || CASE WHEN n = (SELECT count(*) FROM public.sub_service_sop_steps WHERE sub_service_id = ss AND NOT is_deleted) THEN 'yes' ELSE 'no' END || ';';
    -- A real part of 50, on the service with the most clients, must be quick.
    DECLARE big uuid; t0 timestamptz; made integer; want integer; steps integer; BEGIN
      SELECT css.sub_service_id INTO big FROM public.client_sub_services css JOIN public.sub_services s ON s.id = css.sub_service_id AND NOT s.is_deleted AND s.is_active IS NOT FALSE GROUP BY 1 ORDER BY count(*) DESC LIMIT 1;
      UPDATE public.sub_services SET auto_create = true WHERE id = big;
      SELECT count(*) INTO steps FROM public.sub_service_sop_steps WHERE sub_service_id = big AND NOT is_deleted;
      t0 := clock_timestamp();
      PERFORM public.auto_create_deadline_tasks(big, '2098-06', 'monthly', 2098, 6, NULL, date '2098-07-11', (SELECT jsonb_agg(jsonb_build_object('client_id', client_id, 'assigned_to', adm, 'title', 'ZZ auto')) FROM (SELECT DISTINCT css.client_id FROM public.client_sub_services css JOIN public.clients c ON c.id = css.client_id AND NOT c.is_deleted WHERE css.sub_service_id = big AND css.is_active IS NOT FALSE LIMIT 50) q));
      res := res || 'auto_fifty_quick=' || CASE WHEN clock_timestamp() - t0 < interval '3 seconds' THEN 'yes' ELSE 'no' END || ';';
      RAISE NOTICE 'took %', clock_timestamp() - t0;
      SELECT count(*) INTO made FROM public.tasks WHERE sub_service_id = big AND period_key = '2098-06';
      SELECT count(*) INTO want FROM public.task_steps st JOIN public.tasks t ON t.id = st.task_id WHERE t.sub_service_id = big AND t.period_key = '2098-06';
      res := res || 'auto_fifty_made=' || made || ';auto_fifty_steps=' || CASE WHEN want = made * steps THEN 'yes' ELSE 'no' END || ';';
    END;
    UPDATE public.tasks SET is_deleted = true WHERE client_id = c2 AND sub_service_id = ss AND period_key = '2098-05';
    SET LOCAL ROLE service_role;
    ${autoCreate('2098-05')};
    ${back}
    SELECT count(*) INTO n FROM public.tasks WHERE client_id = c2 AND sub_service_id = ss AND period_key = '2098-05' AND NOT is_deleted;
    res := res || 'auto_deleted_stays=' || n || ';';
  END IF;

  -- U. the automatic Tally sync: only a super admin sees or makes its key, and the server can store what it brings
  IF to_regclass('public.tally_sync_keys') IS NULL THEN
    res := res || 'key_by_admin=not_applied;key_by_team=not_applied;key_seen_by_admin=not_applied;key_by_super_admin=not_applied;key_only_one=not_applied;server_scheduled_run=not_applied;server_stores_fee=not_applied;server_closes_case=not_applied;';
  ELSE
    ${asUser('adm')}
    ${attempt('key_by_admin', "INSERT INTO public.tally_sync_keys (key_hash, created_by) VALUES ('zz-adm', adm)")}
    ${back}
    ${asUser('tm')}
    ${attempt('key_by_team', "INSERT INTO public.tally_sync_keys (key_hash, created_by) VALUES ('zz-tm', tm)")}
    ${back}
    ${asUser('prime')}
    UPDATE public.tally_sync_keys SET revoked_at = now() WHERE revoked_at IS NULL;
    ${attempt('key_by_super_admin', "INSERT INTO public.tally_sync_keys (key_hash, created_by) VALUES ('zz-prime', prime)")}
    ${attempt('key_only_one', "INSERT INTO public.tally_sync_keys (key_hash, created_by) VALUES ('zz-second', prime)")}
    ${back}
    ${asUser('adm')}
    SELECT count(*) INTO n FROM public.tally_sync_keys;
    res := res || 'key_seen_by_admin=' || n || ';';
    ${back}
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
    SET LOCAL ROLE service_role;
    ${attempt('server_scheduled_run', "INSERT INTO public.tally_sync_runs (performed_by, source, company, ledger_count, group_count, complete) VALUES (prime, 'scheduled', 'ZZ', 1, 1, true)")}
    ${attempt('server_stores_fee', "INSERT INTO public.tally_invoices (guid, ledger_guid, number, invoice_date, voucher_type, amount, fee) SELECT 'zz-fee', guid, '1', current_date, 'Sales', 118, 100 FROM public.tally_ledgers LIMIT 1")}
    ${attempt('server_closes_case', "UPDATE public.collection_cases SET status = 'closed', closed_reason = 'paid', closed_at = now() WHERE status <> 'closed'")}
    ${back}
  END IF;

  -- N. moving a ledger to another client moves the history of its bills with it
  UPDATE public.tally_ledgers SET client_id = c2 WHERE guid = 'ZZ-A';
  SELECT count(*) INTO n FROM public.bill_events WHERE ledger_guid = 'ZZ-A' AND client_id = c2;
  res := res || 'events_follow_relink=' || n || ';';
  SELECT count(*) INTO n FROM public.bill_claims WHERE ledger_guid = 'ZZ-A' AND client_id = c1;
  res := res || 'claims_left_behind_after_relink=' || n || ';';
`;
}

async function run(): Promise<void> {
  // --with-migrations=<text> replays only the files whose name contains the text (the rest are already applied).
  const flag = process.argv.find((a) => a === '--with-migrations' || a.startsWith('--with-migrations='));
  const withMigrations = !!flag;
  const only = flag?.split('=')[1] ?? '';
  let migrations = '';
  if (withMigrations) {
    migrations = MIGRATIONS.filter((f) => f.includes(only)).map((f) => {
      const sql = readFileSync(join(process.cwd(), 'db', 'migrations', f), 'utf8');
      return sql.replace(/^\s*begin;\s*$/im, '').replace(/^\s*commit;\s*$/im, '');
    }).join('\n');
    // Nothing may ever be saved by this script.
    if (/\bcommit\b/i.test(migrations)) throw new Error('A commit survived in the migration text; refusing to run.');
  }
  const sql = `${withMigrations ? 'BEGIN;' : ''}
    ${migrations}
    DO $$ DECLARE prime uuid; adm uuid; tm uuid; c1 uuid; c2 uuid; gz uuid; ss uuid; n bigint; res text := ''; BEGIN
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
    process.exitCode = 2;
    return;
  }
  const got = Object.fromEntries(m[1].split(';').filter(Boolean).map((p) => p.split('=') as [string, string]));

  const expected: Record<string, string> = {
    ordinary_admin_makes_super_admin: 'blocked',
    ordinary_admin_promotes: 'blocked',
    ordinary_admin_edits_profile: 'allowed',
    ordinary_admin_disables_super_admin: 'blocked',
    ordinary_admin_disables_team_member: 'allowed',
    ordinary_admin_grants_access: 'blocked',
    super_admin_promotes: 'allowed',
    super_admin_history: '1',
    super_admin_invoices: '1',
    super_admin_ledger_links: '2',
    ordinary_admin_history: '0',
    ordinary_admin_invoices: '0',
    ordinary_admin_ledger_links: '0',
    no_capability_ledgers: '0',
    no_capability_bills: '0',
    grant_without_capability_ledgers: '0',
    capability_without_grant_ledgers: '0',
    client_grant_ledgers: '1',
    client_grant_bills: '1',
    view_sees_invoices: '0',
    view_opens_case: 'blocked',
    group_grant_ledgers: '1',
    group_grant_sees_c2_bills: '1',
    group_grant_sees_c1_bills: '0',
    all_grant_ledgers: '2',
    manage_case_granted_client: 'allowed',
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
    eligible_assignees_for_granted_client: '>=1',
    eligible_assignees_for_other_client: '0',
    admin_deletes_case_with_attempts: 'blocked',
    history_insert: 'blocked',
    manager_reads_history: '0',
    manager_reads_ledger_links: '0',
    ...EXTRA_EXPECTED,
  };
  let failed = 0;
  for (const [k, want] of Object.entries(expected)) {
    const have = got[k];
    // A migration waiting to be applied: its checks run with --with-migrations.
    if (have === 'not_applied') { console.log(`skip  ${k} (migration not applied yet)`); continue; }
    const ok = want.startsWith('>=') ? Number(have) >= Number(want.slice(2)) : have === want;
    if (!ok) failed += 1;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${k}: ${have ?? 'missing'} (expected ${want})`);
  }
  console.log(failed === 0 ? '\nAll access checks passed. Nothing was saved.' : `\n${failed} access check(s) failed. Nothing was saved.`);
  process.exitCode = failed === 0 ? 0 : 1;
}

/** Expected results for checks that later migrations add through extraChecks(). */
const EXTRA_EXPECTED: Record<string, string> = {
  notify_other: 'allowed',
  push_save: 'allowed',
  push_own_seen: '1',
  push_direct_write: 'blocked',
  push_moves_to_next_person: '1',
  push_other_seen: '0',
  push_targets_new: '1',
  push_targets_old: '0',
  push_targets_server: '1',
  push_signed_out: 'blocked',
  bill_original_kept: '100',
  quick_tracking: 'allowed',
  quick_tracking_saved: '1',
  quick_sent_event: 'allowed',
  quick_follow_up_event: 'allowed',
  quick_undo_tracking: 'allowed',
  quick_undo_saved: '1',
  quick_undo_event: 'allowed',
  quick_other_client_event: 'blocked',
  quick_other_client_tracking_runs: 'allowed', // runs, but matches no row it may change
  quick_other_client_tracking_rows: '0',
  previous_without_access: '0',
  previous_assigned_client: '1',
  previous_with_capability: '1',
  previous_signed_out: 'blocked',
  key_by_admin: 'blocked',
  key_by_team: 'blocked',
  key_seen_by_admin: '0',
  key_by_super_admin: 'allowed',
  key_only_one: 'blocked',
  server_scheduled_run: 'allowed',
  server_stores_fee: 'allowed',
  server_closes_case: 'allowed',
  check_no_access: 'blocked',
  check_own: 'blocked',
  check_skip: 'blocked',
  check_other: '1',
  check_send_back: '1',
  check_old_closed: '0',
  auto_as_admin: 'blocked',
  auto_switched_off: 'blocked',
  auto_team_switch: '0',
  auto_same_steps: 'yes',
  auto_fifty_quick: 'yes',
  auto_fifty_made: '50',
  auto_fifty_steps: 'yes',
  auto_created: '1',
  auto_second_run: '1',
  auto_deleted_stays: '0',
  staff_clears_bill_rows: '0',
  super_admin_clears_bill_rows: '1',
  bill_cleared_with_date: '1',
  bill_reopened_clears_date: '1',
  granted_client_receipts: '1',
  staff_writes_receipt: 'blocked',
  ordinary_admin_receipts: '2', // admins reach every receivable
  tracking_granted_bill: 'allowed',
  tracking_other_client_bill: 'blocked',
  tracking_change_client: 'blocked',
  tracking_change_follow_up: 'allowed',
  claim_granted_bill: 'allowed',
  claim_part_payment_second: 'allowed',
  claim_as_someone_else: 'blocked',
  claim_other_client: 'blocked',
  claim_edit_amount: 'blocked',
  claim_self_confirm: 'blocked',
  claim_void_own: 'allowed',
  claim_unvoid: 'blocked',
  event_granted_bill: 'allowed',
  event_client_level_note: 'allowed',
  event_other_client: 'blocked',
  event_as_someone_else: 'blocked',
  events_survive_delete: '>=3',
  reads_own_events: '>=1',
  reads_other_client_events: '0',
  super_admin_confirms_claim: 'allowed',
  events_edited_rows: '0',
  events_follow_relink: '>=1',
  claims_left_behind_after_relink: '0',
  super_admin_cash_accounts: '1',
  super_admin_outflows: '1',
  super_admin_writes_cash: 'allowed',
  super_admin_payroll_profiles: '1',
  super_admin_payroll_runs: '1',
  super_admin_payroll_settings: '1',
  ordinary_admin_payroll_profiles: '0',
  ordinary_admin_payroll_runs: '0',
  ordinary_admin_writes_payroll: 'blocked',
  staff_payroll_profiles: '0',
  staff_payroll_settings: '0',
  staff_reads_own_payslip: '1',
  staff_writes_own_payslip: 'blocked',
  super_admin_payroll_adjustments: '1',
  ordinary_admin_payroll_adjustments: '0',
  staff_payroll_adjustments: '0',
  staff_writes_adjustment: 'blocked',
  super_admin_leave_plans: '1',
  super_admin_assigns_plan: 'allowed',
  ordinary_admin_leave_plans: '0',
  ordinary_admin_writes_plan: 'blocked',
  staff_leave_plans: '0',
  staff_writes_plan: 'blocked',
  ordinary_admin_cash_accounts: '0',
  ordinary_admin_outflows: '0',
  ordinary_admin_writes_cash: 'blocked',
  staff_cash_accounts: '0',
  team_reads_others_attendance: '0',
  team_reads_own_attendance: '1',
  view_all_reads_attendance: '1',
  admin_reads_attendance: '>=1',
  team_grants_capability: 'blocked',
  admin_still_active: '1',
  self_grant_rows: '0',
  edit_caps_read_other_task: '0',
  co_assignee_reads_task: '1',
  view_cap_reads_other_task: '1',
};

run().catch((e) => { console.error(e); process.exitCode = 2; });
