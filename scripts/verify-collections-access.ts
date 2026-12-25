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
  '2026-12-28-service-trackers.sql',
  '2026-12-29-shared-pan-and-gst-registrations.sql',
  '2026-12-30-billing-sheet.sql',
  '2026-12-31-one-sheet-everywhere.sql',
  '2027-01-01-firm-settings.sql',
  '2027-01-02-registers.sql',
  '2027-01-03-rules.sql',
].filter((f) => existsSync(join(process.cwd(), 'db', 'migrations', f)));

/** What the billing sheet checks should find. The Tally steps must work the same with the firm's own values in place. */
const SHEET_EXPECTED: Record<string, string> = {
  sheet_team_adds_column: 'blocked', sheet_same_name_as_tracker: 'allowed', sheet_same_name_twice: 'blocked',
  sheet_save_granted: 'saved', sheet_values_seen: '1', sheet_history_seen: '1', sheet_tracking_saved: '1', sheet_event_saved: '1',
  sheet_clash_value: 'clash', sheet_clash_tracking: 'clash', sheet_clash_kept: '1', sheet_save_other: 'blocked', sheet_direct_other: 'blocked', sheet_direct_logged: '2',
  sheet_history_forged: 'blocked', sheet_history_edited: 'blocked', sheet_unknown_field: 'blocked', sheet_formula_value: 'blocked',
  sheet_view_only_save: 'blocked', sheet_view_only_reads: '1', sheet_no_capability_reads: '0', sheet_other_client_reads: '0',
  sheet_default_by_team: 'blocked', sheet_default_by_admin: 'allowed', sheet_default_private: 'blocked',
  sheet_tally_upsert: 'allowed', sheet_tally_amount: '1', sheet_tally_cleared: '1', sheet_cleared_save: 'blocked', sheet_values_after_clear: '1', sheet_tally_reopened: '1',
  sheet_all_fields: 'saved', sheet_all_fields_seen: '1', sheet_all_events: '3', sheet_same_again: 'saved', sheet_promise_cleared: 'saved', sheet_undo: 'saved', sheet_undo_seen: '1', sheet_value_cleared: 'saved', sheet_value_gone: '0',
  sheet_after_relink: '1', sheet_after_relink_old: '0',
};
const SHEET_CHECKS = Object.keys(SHEET_EXPECTED);

/** What the tasks, clients and tracker sheets add: views of their own, and client values for people who edit clients. */
const SETTINGS_EXPECTED: Record<string, string> = {
  set_team_adds: 'blocked', set_admin_adds: 'allowed', set_admin_unknown: 'blocked', set_team_reads: '1', set_team_changed: '0', set_admin_deletes: 'blocked',
};
/** ZZ people: c1 seen by tm (viewer, then editor), c2 not. ZZ admins is for admins only. */
const REGISTER_EXPECTED: Record<string, string> = {
  reg_team_makes: 'blocked', reg_admin_makes: 'allowed', reg_same_column_name: 'allowed', reg_same_name_twice: 'blocked', reg_column_without_register: 'blocked',
  reg_viewer_registers: '1', reg_viewer_columns: '1', reg_viewer_rows: '1', reg_viewer_values: '1', reg_viewer_adds: 'blocked', reg_viewer_writes: 'blocked', reg_viewer_renamed: '0',
  reg_editor_adds: 'allowed', reg_editor_adds_other_client: 'blocked', reg_editor_adds_no_client: 'blocked', reg_editor_writes: 'allowed', reg_editor_writes_admins: 'blocked', reg_editor_wrong_column: 'blocked',
  reg_editor_moves: 'blocked', reg_editor_bins: '1', reg_editor_writes_in_bin: 'blocked', reg_editor_restores: '1', reg_editor_deletes: 'blocked', reg_history: '6', reg_history_written_by_hand: 'blocked',
  reg_closed_seen: '0', reg_about_kept: 'blocked',
};

/** Rules: admins make them, only the scheduled job acts, and it is told who may see a record by the ordinary access rules. */
const RULE_EXPECTED: Record<string, string> = {
  rule_team_makes: 'blocked', rule_admin_makes: 'allowed', rule_admin_odd_source: 'blocked', rule_admin_deletes: 'blocked', rule_admin_writes_log: 'allowed', rule_admin_deletes_log: 'blocked', rule_admin_asks_who: 'admin', rule_admin_after: 'same', rule_team_asks_who: 'blocked', rule_team_writes_log: 'blocked', rule_team_reads: '0', rule_team_reads_log: '0',
  rule_job_logs: 'allowed', rule_job_same_twice: 'blocked', rule_job_notes_seen: 'allowed', rule_job_notes_run: 'allowed', rule_job_own_bill_column: 'allowed', rule_job_next_call: 'allowed', rule_job_bill_event: 'allowed', rule_job_task: 'allowed',
  rule_who_own_client: 'admin+team', rule_who_other_client: 'admin', rule_who_task: 'admin', rule_who_bill_none: 'admin', rule_who_bill_viewer: 'admin+team', rule_who_bill_viewer_changes: 'admin', rule_role_after: 'service_role',
};
const EVERY_SHEET_EXPECTED: Record<string, string> = {
  every_view_tasks: 'allowed', every_view_tracker: 'allowed', every_view_unknown: 'blocked', every_view_bad_id: 'blocked',
  every_client_value_plain: 'blocked', every_client_value_editor: 'allowed', every_client_value_seen: '1', every_client_value_other: 'blocked',
};

/** What the shared PAN and GST registration checks should find. */
const GST_EXPECTED: Record<string, string> = {
  gst_existing_tasks_same: 'yes',
  pan_second_unconfirmed: 'blocked', pan_second_confirmed: 'allowed', pan_second_same_name: 'blocked', pan_lookup_admin: '2', pan_lookup_team_plain: 'blocked', pan_lookup_team_count: '2', pan_lookup_team_names: '1',
  gst_add_other_pan: 'blocked', gst_add_main_again: 'blocked', gst_add_admin: 'allowed', gst_add_twice: 'blocked', gst_add_team_plain: 'blocked', gst_team_sees_own: '1', gst_team_edits: '0',
  gst_clear_main: 'blocked', gst_change_pan: 'blocked', gst_deadline_rows: '2', gst_deadline_rows_plain: '1', gst_two_tasks: '2', gst_old_style_rows: '0', gst_repeat: '0', gst_duplicate_main: 'blocked', gst_duplicate_other: 'blocked', gst_duplicate_key: 'blocked',
  gst_wrong_client: 'blocked', gst_foreign_registration: '0', gst_auto_two: '2', gst_auto_repeat: '0', gst_main_closed_rows: '1', gst_main_closed_create: '0', gst_closed_create: '0',
  gst_not_needed_each: 'allowed', gst_not_needed_twice: 'blocked', gst_delete_used: 'blocked',
};
const GST_CHECKS = Object.keys(GST_EXPECTED);

/** What the tracker checks should find. */
const TRACKER_EXPECTED: Record<string, string> = {
  trk_team_publishes: 'blocked', trk_team_adds_column: 'blocked', trk_team_not_needed: 'blocked', trk_admin_publishes: 'allowed',
  trk_open_task_stages: '3', trk_done_task_stages: '0', trk_new_task_stages: '3', trk_conditional_optional: '1',
  trk_sign_out_of_order: 'blocked', trk_sign_as_other: 'blocked', trk_sign_first: 'allowed', trk_same_person: 'blocked', trk_not_chosen: 'blocked',
  trk_value_own_task: 'allowed', trk_value_other_task: 'blocked', trk_client_value_own: 'allowed', trk_file_own: 'allowed', trk_file_other: 'blocked',
  trk_second_person: 'allowed', trk_hide_stages: 'allowed', trk_signed_stage_kept: '2', trk_unsigned_hidden_gone: '1', trk_own_step_kept: '1',
  // A finished task that opens again, and one moved to another service and back.
  trk_reopened_stages: '3', trk_moved_away_stages: '1', trk_moved_away_required: '0', trk_moved_back_stages: '3',
  // The real checklists become trackers: no sign-off changes or is left behind, nothing is doubled, and it is quick.
  trk_adopt_signoffs: 'same', trk_adopt_left_behind: '0', trk_adopt_doubled: '0', trk_adopt_time: 'quick',
  // What the imports save, as the tables accept it.
  imp_login_admin: 'allowed', imp_login_team: 'allowed', imp_dsc_admin: 'allowed', imp_dsc_team: 'allowed', imp_dsc_same_day: 'blocked',
};
const TRACKER_CHECKS = Object.keys(TRACKER_EXPECTED);

const asUser = (id: string) =>
  `PERFORM set_config('request.jwt.claims', json_build_object('sub', ${id}, 'role', 'authenticated')::text, true); SET LOCAL ROLE authenticated;`;
const back = 'RESET ROLE;';

const autoCreate = (key: string) =>
  `PERFORM public.auto_create_deadline_tasks(ss, '${key}', 'monthly', 2098, 5, NULL, date '2098-06-11', jsonb_build_array(jsonb_build_object('client_id', c2, 'assigned_to', adm, 'title', 'ZZ auto')))`;

/** Run a statement as the current role and record whether it was allowed. */
/** The rows an import sends, with and without the optional parts. */
const LOGINS = (tag: string) => `INSERT INTO public.credentials (client_id, portal_name, portal_url, username, encrypted_password, security_question, encrypted_security_answer)
  VALUES (c1, 'ZZ ${tag}', NULL, 'zz', NULL, NULL, NULL), (c1, 'ZZ ${tag}', 'https://example.com', NULL, 'x', 'q', 'x')`;
const CERTIFICATES = (who: string) => `INSERT INTO public.dsc_records (client_id, holder_name, holder_contact_email, holder_phone, dsc_class, dsc_type, certificate_serial, certificate_issuer, issued_date,
  expiry_date, status, custodian_name, custodian_phone, physical_location, registered_portals, encrypted_pin, encrypted_password, created_by, updated_by)
  SELECT c1, 'ZZ ' || st || k || ty, NULL, NULL, k, ty, NULL, NULL, NULL, date '2030-01-01', st, NULL, NULL, NULL, CASE WHEN st = 'active' THEN ARRAY['GST'] ELSE ARRAY[]::text[] END, NULL, NULL, ${who}, ${who}
  FROM unnest(ARRAY['active', 'revoked', 'suspended', 'expired']) st, unnest(ARRAY['Class 2', 'Class 3']) k, unnest(ARRAY['eToken', 'eSign']) ty`;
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

  -- X. trackers: stages reach tasks, and the database holds the sign-off rules
  IF to_regclass('public.service_trackers') IS NULL THEN
    res := res || '${TRACKER_CHECKS.map((k) => `${k}=not_applied;`).join('')}';
  ELSE
    DECLARE sv uuid; t1 uuid; t2 uuid; told uuid; tdone uuid; col uuid; items jsonb; before text; after text; adopted uuid[]; started timestamptz;
      s1 text := '11111111-1111-4111-8111-111111111111'; s2 text := '11111111-1111-4111-8111-111111111112'; s3 text := '11111111-1111-4111-8111-111111111113'; BEGIN
      INSERT INTO public.sub_services (service_id, code, name) SELECT service_id, 'ZZ-TRK', 'ZZ tracker' FROM public.sub_services LIMIT 1 RETURNING id INTO sv;
      INSERT INTO public.tasks (client_id, sub_service_id, title, assigned_to) VALUES (c1, sv, 'ZZ trk old', tm) RETURNING id INTO told;
      INSERT INTO public.task_steps (task_id, step_order, title) VALUES (told, 1, 'Own step');
      INSERT INTO public.tasks (client_id, sub_service_id, title, status) VALUES (c2, sv, 'ZZ trk done', 'completed') RETURNING id INTO tdone;
      items := jsonb_build_array(
        jsonb_build_object('type', 'stage', 'id', s1, 'name', 'Prepared', 'people', '[]'::jsonb),
        jsonb_build_object('type', 'stage', 'id', s2, 'name', 'Checked', 'people', '[]'::jsonb, 'after', s1, 'notSameAs', s1),
        jsonb_build_object('type', 'stage', 'id', s3, 'name', 'Filed', 'people', jsonb_build_array(prime), 'onlyIf', jsonb_build_object('columnId', s1, 'op', 'filled', 'value', '')));
      DELETE FROM public.staff_capabilities WHERE user_id = tm;
      INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'tasks.complete', prime);
      ${asUser('tm')}
      ${attempt('trk_team_publishes', 'PERFORM public.publish_tracker(sv, items)')}
      ${attempt('trk_team_adds_column', "INSERT INTO public.tracker_columns (name, kind) VALUES ('ZZ team', 'text')")}
      ${attempt('trk_team_not_needed', "INSERT INTO public.tracker_not_needed (sub_service_id, client_id, reason) VALUES (sv, c1, 'x')")}
      ${back}
      ${asUser('adm')}
      ${attempt('trk_admin_publishes', 'PERFORM public.publish_tracker(sv, items)')}
      INSERT INTO public.tracker_columns (name, kind) VALUES ('ZZ col', 'text') RETURNING id INTO col;
      ${back}
      SELECT count(*) INTO n FROM public.task_steps WHERE task_id = told AND tracker_stage_id IS NOT NULL; res := res || 'trk_open_task_stages=' || n || ';';
      SELECT count(*) INTO n FROM public.task_steps WHERE task_id = tdone; res := res || 'trk_done_task_stages=' || n || ';';
      UPDATE public.tasks SET status = 'in_progress' WHERE id = tdone;
      SELECT count(*) INTO n FROM public.task_steps WHERE task_id = tdone AND tracker_stage_id IS NOT NULL; res := res || 'trk_reopened_stages=' || n || ';';
      ${asUser('adm')}
      UPDATE public.task_steps SET completed_at = now(), completed_by = adm WHERE task_id = tdone AND tracker_stage_id = s1::uuid;
      ${back}
      UPDATE public.tasks SET sub_service_id = (SELECT x.id FROM public.sub_services x WHERE x.id <> sv LIMIT 1) WHERE id = tdone;
      SELECT count(*) INTO n FROM public.task_steps WHERE task_id = tdone; res := res || 'trk_moved_away_stages=' || n || ';';
      SELECT count(*) INTO n FROM public.task_steps WHERE task_id = tdone AND is_required; res := res || 'trk_moved_away_required=' || n || ';';
      UPDATE public.tasks SET sub_service_id = sv WHERE id = tdone;
      SELECT count(*) INTO n FROM public.task_steps WHERE task_id = tdone; res := res || 'trk_moved_back_stages=' || n || ';';
      INSERT INTO public.tasks (client_id, sub_service_id, title, assigned_to) VALUES (c1, sv, 'ZZ trk new', tm) RETURNING id INTO t1;
      INSERT INTO public.tasks (client_id, sub_service_id, title) VALUES (c2, sv, 'ZZ trk other') RETURNING id INTO t2;
      SELECT count(*) INTO n FROM public.task_steps WHERE task_id = t1 AND tracker_stage_id IS NOT NULL; res := res || 'trk_new_task_stages=' || n || ';';
      SELECT count(*) INTO n FROM public.task_steps WHERE task_id = t1 AND NOT is_required; res := res || 'trk_conditional_optional=' || n || ';';
      ${asUser('tm')}
      ${attempt('trk_sign_out_of_order', "UPDATE public.task_steps SET completed_at = now(), completed_by = tm WHERE task_id = t1 AND tracker_stage_id = s2::uuid")}
      ${attempt('trk_sign_as_other', "UPDATE public.task_steps SET completed_at = now(), completed_by = adm WHERE task_id = t1 AND tracker_stage_id = s1::uuid")}
      ${attempt('trk_sign_first', "UPDATE public.task_steps SET completed_at = now(), completed_by = tm WHERE task_id = t1 AND tracker_stage_id = s1::uuid")}
      ${attempt('trk_same_person', "UPDATE public.task_steps SET completed_at = now(), completed_by = tm WHERE task_id = t1 AND tracker_stage_id = s2::uuid")}
      ${attempt('trk_not_chosen', "UPDATE public.task_steps SET completed_at = now(), completed_by = tm WHERE task_id = t1 AND tracker_stage_id = s3::uuid")}
      ${attempt('trk_value_own_task', "INSERT INTO public.tracker_task_values (task_id, column_id, value) VALUES (t1, col, 'x')")}
      ${attempt('trk_value_other_task', "INSERT INTO public.tracker_task_values (task_id, column_id, value) VALUES (t2, col, 'x')")}
      ${attempt('trk_client_value_own', "INSERT INTO public.tracker_client_values (client_id, column_id, fy, value) VALUES (c1, col, 'FY2025-26', '1')")}
      ${attempt('trk_file_own', "INSERT INTO storage.objects (bucket_id, name) VALUES ('tracker-files', t1 || '/a.pdf')")}
      ${attempt('trk_file_other', "INSERT INTO storage.objects (bucket_id, name) VALUES ('tracker-files', t2 || '/a.pdf')")}
      ${back}
      ${asUser('adm')}
      ${attempt('trk_second_person', "UPDATE public.task_steps SET completed_at = now(), completed_by = adm WHERE task_id = t1 AND tracker_stage_id = s2::uuid")}
      ${attempt('trk_hide_stages', "PERFORM public.publish_tracker(sv, jsonb_build_array(jsonb_set(items->0, '{hidden}', 'true'), items->1, jsonb_set(items->2, '{hidden}', 'true')))")}
      ${back}
      SELECT count(*) INTO n FROM public.task_steps WHERE task_id = t1 AND tracker_stage_id IS NOT NULL; res := res || 'trk_signed_stage_kept=' || n || ';';
      SELECT count(*) INTO n FROM public.task_steps WHERE task_id = told AND tracker_stage_id IS NOT NULL; res := res || 'trk_unsigned_hidden_gone=' || n || ';';
      SELECT count(*) INTO n FROM public.task_steps WHERE task_id = told AND title = 'Own step'; res := res || 'trk_own_step_kept=' || n || ';';

      SELECT md5(string_agg(id || '|' || completed_at || '|' || coalesce(completed_by::text, ''), ',' ORDER BY id)) INTO before FROM public.task_steps WHERE completed_at IS NOT NULL;
      SELECT array_agg(DISTINCT t.sub_service_id) INTO adopted FROM public.task_templates t JOIN public.task_template_steps s ON s.task_template_id = t.id
        WHERE NOT t.is_deleted AND NOT s.is_deleted AND t.sub_service_id IS NOT NULL;
      started := clock_timestamp();
      ${asUser('adm')}
      FOREACH sv IN ARRAY adopted LOOP
        SELECT jsonb_agg(jsonb_build_object('type', 'stage', 'id', gen_random_uuid(), 'name', s.title, 'people', '[]'::jsonb, 'templateStepId', s.id) ORDER BY s.step_order) INTO items
          FROM public.task_template_steps s JOIN public.task_templates t ON t.id = s.task_template_id WHERE t.sub_service_id = sv AND NOT t.is_deleted AND NOT s.is_deleted;
        PERFORM public.publish_tracker(sv, items);
      END LOOP;
      ${back}
      res := res || 'trk_adopt_time=' || CASE WHEN clock_timestamp() - started < interval '4 seconds' THEN 'quick' ELSE (clock_timestamp() - started)::text END || ';';
      SELECT md5(string_agg(id || '|' || completed_at || '|' || coalesce(completed_by::text, ''), ',' ORDER BY id)) INTO after FROM public.task_steps WHERE completed_at IS NOT NULL;
      res := res || 'trk_adopt_signoffs=' || CASE WHEN before = after THEN 'same' ELSE 'changed' END || ';';
      SELECT count(*) INTO n FROM public.task_steps s JOIN public.tasks t ON t.id = s.task_id JOIN public.task_template_steps x ON x.id = s.source_template_step_id
        WHERE t.sub_service_id = ANY (adopted) AND s.completed_at IS NOT NULL AND NOT x.is_deleted AND s.tracker_stage_id IS NULL;
      res := res || 'trk_adopt_left_behind=' || n || ';';
      SELECT count(*) INTO n FROM (SELECT 1 FROM public.task_steps s JOIN public.tasks t ON t.id = s.task_id
        WHERE t.sub_service_id = ANY (adopted) AND NOT t.is_deleted AND t.status NOT IN ('completed', 'cancelled') GROUP BY s.task_id, lower(btrim(s.title)) HAVING count(*) > 1) d;
      res := res || 'trk_adopt_doubled=' || n || ';';

      DELETE FROM public.staff_capabilities WHERE user_id = tm;
      INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'credentials.manage', prime), (tm, 'dsc.manage', prime);
      ${asUser('adm')}
      ${attempt('imp_login_admin', LOGINS('a'))}
      ${attempt('imp_dsc_admin', CERTIFICATES('adm'))}
      ${attempt('imp_dsc_same_day', "INSERT INTO public.dsc_records (client_id, holder_name, dsc_class, dsc_type, issued_date, expiry_date) VALUES (c1, 'ZZ', 'Class 3', 'eToken', current_date, current_date)")}
      ${back}
      ${asUser('tm')}
      ${attempt('imp_login_team', LOGINS('t'))}
      ${attempt('imp_dsc_team', CERTIFICATES('tm'))}
      ${back}
    END;
  END IF;

  -- Y. clients who share a PAN, and clients with several GST registrations (made-up numbers)
  IF to_regclass('public.client_gst_registrations') IS NULL THEN
    res := res || '${GST_CHECKS.map((k) => `${k}=not_applied;`).join('')}';
  ELSE
    DECLARE a uuid; b uuid; sv uuid; plain uuid; r1 uuid; out jsonb; yr int := 2098; BEGIN
      SELECT count(*) INTO n FROM public.tasks WHERE gst_registration_id IS NOT NULL;
      res := res || 'gst_existing_tasks_same=' || CASE WHEN n = 0 OR EXISTS (SELECT 1 FROM public.client_gst_registrations) THEN 'yes' ELSE 'no' END || ';';
      INSERT INTO public.clients (business_name, pan, gstin) VALUES ('ZZ Textiles', 'ZZZZZ0000Z', '33ZZZZZ0000Z1Z5') RETURNING id INTO a;
      INSERT INTO public.sub_services (service_id, code, name, period_type, per_gst_registration, auto_create) SELECT service_id, 'ZZ-GST', 'ZZ return', 'monthly', true, true FROM public.sub_services LIMIT 1 RETURNING id INTO sv;
      INSERT INTO public.sub_services (service_id, code, name, period_type) SELECT service_id, 'ZZ-PLN', 'ZZ plain', 'monthly' FROM public.sub_services LIMIT 1 RETURNING id INTO plain;
      INSERT INTO public.client_sub_services (client_id, sub_service_id) VALUES (a, sv), (a, plain);
      DELETE FROM public.staff_capabilities WHERE user_id = tm;
      UPDATE public.users_profile SET active_role_template_id = NULL WHERE id = tm;
      INSERT INTO public.team_client_assignment (team_user_id, client_id, role, assigned_from) VALUES (tm, a, 'support', current_date);

      ${asUser('adm')}
      ${attempt('pan_second_unconfirmed', "INSERT INTO public.clients (business_name, pan) VALUES ('ZZ Catering', 'ZZZZZ0000Z')")}
      ${attempt('pan_second_confirmed', "INSERT INTO public.clients (business_name, pan, shares_pan) VALUES ('ZZ Catering', 'ZZZZZ0000Z', true) RETURNING id INTO b")}
      ${attempt('pan_second_same_name', "INSERT INTO public.clients (business_name, pan, shares_pan) VALUES (' zz  textiles', 'ZZZZZ0000Z', true)")}
      res := res || 'pan_lookup_admin=' || (public.clients_with_pan('zzzzz0000z')->>'count') || ';';
      ${attempt('gst_add_other_pan', "INSERT INTO public.client_gst_registrations (client_id, gstin) VALUES (a, '32YYYYY0000Y1Z5')")}
      ${attempt('gst_add_main_again', "INSERT INTO public.client_gst_registrations (client_id, gstin) VALUES (a, '33ZZZZZ0000Z1Z5')")}
      ${attempt('gst_add_admin', "INSERT INTO public.client_gst_registrations (client_id, gstin) VALUES (a, '32ZZZZZ0000Z1Z7') RETURNING id INTO r1")}
      ${attempt('gst_add_twice', "INSERT INTO public.client_gst_registrations (client_id, gstin) VALUES (a, '32ZZZZZ0000Z1Z7')")}
      ${attempt('gst_clear_main', "UPDATE public.clients SET gstin = NULL WHERE id = a")}
      ${attempt('gst_change_pan', "UPDATE public.clients SET pan = 'YYYYY0000Y' WHERE id = a")}
      SELECT count(*) INTO n FROM jsonb_array_elements(public.list_deadline_clients(sv, '2098-01')); res := res || 'gst_deadline_rows=' || n || ';';
      SELECT count(*) INTO n FROM jsonb_array_elements(public.list_deadline_clients(plain, '2098-01')); res := res || 'gst_deadline_rows_plain=' || n || ';';
      out := public.create_deadline_tasks(sv, '2098-01', 'monthly', yr, 1, NULL, date '2098-02-11', 'medium', jsonb_build_array(
        jsonb_build_object('client_id', a, 'assigned_to', tm, 'title', 'ZZ main'), jsonb_build_object('client_id', a, 'registration_id', r1, 'assigned_to', tm, 'title', 'ZZ other')));
      res := res || 'gst_two_tasks=' || jsonb_array_length(out->'created') || ';';
      out := public.create_deadline_tasks(sv, '2098-01', 'monthly', yr, 1, NULL, date '2098-02-11', 'medium', jsonb_build_array(jsonb_build_object('client_id', a, 'assigned_to', tm, 'title', 'ZZ main')));
      res := res || 'gst_old_style_rows=' || jsonb_array_length(out->'created') || ';';
      out := public.create_deadline_tasks(sv, '2098-01', 'monthly', yr, 1, NULL, date '2098-02-11', 'medium', jsonb_build_array(jsonb_build_object('client_id', a, 'registration_id', r1, 'assigned_to', tm, 'title', 'ZZ other')));
      res := res || 'gst_repeat=' || jsonb_array_length(out->'created') || ';';
      out := public.create_deadline_tasks(sv, '2098-02', 'monthly', yr, 2, NULL, date '2098-03-11', 'medium', jsonb_build_array(jsonb_build_object('client_id', b, 'registration_id', r1, 'assigned_to', tm, 'title', 'ZZ')));
      res := res || 'gst_foreign_registration=' || jsonb_array_length(out->'created') || ';';
      ${attempt('gst_duplicate_main', "INSERT INTO public.tasks (client_id, sub_service_id, title, period_year, period_month) VALUES (a, sv, 'ZZ', yr, 1)")}
      ${attempt('gst_duplicate_other', "INSERT INTO public.tasks (client_id, sub_service_id, title, period_year, period_month, gst_registration_id) VALUES (a, sv, 'ZZ', yr, 1, r1)")}
      ${attempt('gst_duplicate_key', "INSERT INTO public.tasks (client_id, sub_service_id, title, period_key) VALUES (a, sv, 'ZZ', '2098-01')")}
      ${attempt('gst_wrong_client', "INSERT INTO public.tasks (client_id, sub_service_id, title, gst_registration_id) VALUES (b, sv, 'ZZ', r1)")}
      ${attempt('gst_not_needed_each', "INSERT INTO public.tracker_not_needed (sub_service_id, client_id, gst_registration_id, reason) VALUES (sv, a, NULL, 'x'), (sv, a, r1, 'x')")}
      ${attempt('gst_not_needed_twice', "INSERT INTO public.tracker_not_needed (sub_service_id, client_id, reason) VALUES (sv, a, 'x')")}
      ${attempt('gst_delete_used', "DELETE FROM public.client_gst_registrations WHERE id = r1")}
      ${back}

      SET LOCAL ROLE service_role;
      out := public.auto_create_deadline_tasks(sv, '2098-03', 'monthly', yr, 3, NULL, date '2098-04-11', jsonb_build_array(
        jsonb_build_object('client_id', a, 'assigned_to', tm, 'title', 'ZZ main'), jsonb_build_object('client_id', a, 'registration_id', r1, 'assigned_to', tm, 'title', 'ZZ other')));
      res := res || 'gst_auto_two=' || jsonb_array_length(out->'created') || ';';
      out := public.auto_create_deadline_tasks(sv, '2098-03', 'monthly', yr, 3, NULL, date '2098-04-11', jsonb_build_array(
        jsonb_build_object('client_id', a, 'assigned_to', tm, 'title', 'ZZ main'), jsonb_build_object('client_id', a, 'registration_id', r1, 'assigned_to', tm, 'title', 'ZZ other')));
      res := res || 'gst_auto_repeat=' || jsonb_array_length(out->'created') || ';';
      ${back}

      ${asUser('tm')}
      ${attempt('pan_lookup_team_plain', "PERFORM public.clients_with_pan('ZZZZZ0000Z')")}
      ${attempt('gst_add_team_plain', "INSERT INTO public.client_gst_registrations (client_id, gstin) VALUES (a, '29ZZZZZ0000Z1Z1')")}
      SELECT count(*) INTO n FROM public.client_gst_registrations WHERE client_id = a; res := res || 'gst_team_sees_own=' || n || ';';
      UPDATE public.client_gst_registrations SET is_active = false WHERE id = r1; GET DIAGNOSTICS n = ROW_COUNT; res := res || 'gst_team_edits=' || n || ';';
      ${back}
      INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'clients.create', prime);
      ${asUser('tm')}
      out := public.clients_with_pan('ZZZZZ0000Z');
      res := res || 'pan_lookup_team_count=' || (out->>'count') || ';pan_lookup_team_names=' || jsonb_array_length(out->'names') || ';';
      ${back}

      UPDATE public.clients SET main_gst_closed = true WHERE id = a;
      ${asUser('adm')}
      SELECT count(*) INTO n FROM jsonb_array_elements(public.list_deadline_clients(sv, '2098-04')); res := res || 'gst_main_closed_rows=' || n || ';';
      out := public.create_deadline_tasks(sv, '2098-04', 'monthly', yr, 4, NULL, date '2098-05-11', 'medium', jsonb_build_array(jsonb_build_object('client_id', a, 'assigned_to', tm, 'title', 'ZZ')));
      res := res || 'gst_main_closed_create=' || jsonb_array_length(out->'created') || ';';
      UPDATE public.client_gst_registrations SET is_active = false WHERE id = r1;
      out := public.create_deadline_tasks(sv, '2098-04', 'monthly', yr, 4, NULL, date '2098-05-11', 'medium', jsonb_build_array(jsonb_build_object('client_id', a, 'registration_id', r1, 'assigned_to', tm, 'title', 'ZZ')));
      res := res || 'gst_closed_create=' || jsonb_array_length(out->'created') || ';';
      ${back}
    END;
  END IF;

  -- One sheet everywhere
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'tracker_client_values_client_editor') THEN
    res := res || '${Object.keys(EVERY_SHEET_EXPECTED).map((c) => `${c}=not_applied;`).join('')}';
  ELSE
    DECLARE col uuid; given int; BEGIN
      INSERT INTO public.tracker_columns (name, kind, scope) VALUES ('ZZ about client', 'text', 'client') RETURNING id INTO col;
      INSERT INTO public.team_client_assignment (client_id, team_user_id, assigned_from) SELECT c1, tm, current_date WHERE NOT EXISTS (SELECT 1 FROM public.team_client_assignment WHERE client_id = c1 AND team_user_id = tm); GET DIAGNOSTICS given = ROW_COUNT;
      CREATE TEMP TABLE zz_caps ON COMMIT DROP AS SELECT * FROM public.staff_capabilities WHERE user_id = tm;
      DELETE FROM public.staff_capabilities WHERE user_id = tm;
      ${asUser('tm')}
      ${attempt('every_view_tasks', "INSERT INTO public.saved_views (owner_id, scope, name) VALUES (tm, 'task_sheet', 'ZZ t')")}
      ${attempt('every_view_tracker', "INSERT INTO public.saved_views (owner_id, scope, name) VALUES (tm, 'tracker:11111111-1111-4111-8111-111111111111', 'ZZ t')")}
      ${attempt('every_view_unknown', "INSERT INTO public.saved_views (owner_id, scope, name) VALUES (tm, 'other', 'ZZ t')")}
      ${attempt('every_view_bad_id', "INSERT INTO public.saved_views (owner_id, scope, name) VALUES (tm, 'tracker:abc', 'ZZ t')")}
      ${attempt('every_client_value_plain', "INSERT INTO public.tracker_client_values (client_id, column_id, fy, value) VALUES (c1, col, '', '1')")}
      ${back}
      INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'clients.edit', prime);
      ${asUser('tm')}
      ${attempt('every_client_value_editor', "INSERT INTO public.tracker_client_values (client_id, column_id, fy, value) VALUES (c1, col, '', '1')")}
      ${count('every_client_value_seen', 'tracker_client_values', 'column_id = col')}
      ${attempt('every_client_value_other', "INSERT INTO public.tracker_client_values (client_id, column_id, fy, value) VALUES (c2, col, '', '1')")}
      ${back}
      DELETE FROM public.staff_capabilities WHERE user_id = tm;
      INSERT INTO public.staff_capabilities SELECT * FROM zz_caps;
      IF given > 0 THEN DELETE FROM public.team_client_assignment WHERE client_id = c1 AND team_user_id = tm; END IF;
    END;
  END IF;

  -- Lists and numbers
  IF to_regclass('public.firm_settings') IS NULL THEN
    res := res || '${Object.keys(SETTINGS_EXPECTED).map((c) => `${c}=not_applied;`).join('')}';
  ELSE
    DELETE FROM public.firm_settings;
    ${asUser('tm')} ${attempt('set_team_adds', "INSERT INTO public.firm_settings (key, value) VALUES ('soon_days', '9')")} ${back}
    ${asUser('adm')} ${attempt('set_admin_adds', "INSERT INTO public.firm_settings (key, value) VALUES ('soon_days', '9')")}
    ${attempt('set_admin_unknown', "INSERT INTO public.firm_settings (key, value) VALUES ('anything', '9')")}
    ${attempt('set_admin_deletes', 'DELETE FROM public.firm_settings')} ${back}
    ${asUser('tm')} ${count('set_team_reads', 'firm_settings')}
    UPDATE public.firm_settings SET value = '30' WHERE key = 'soon_days'; GET DIAGNOSTICS n = ROW_COUNT; res := res || 'set_team_changed=' || n || ';'; ${back}
  END IF;

  -- Registers
  IF to_regclass('public.registers') IS NULL THEN
    res := res || '${Object.keys(REGISTER_EXPECTED).map((c) => `${c}=not_applied;`).join('')}';
  ELSE
    DECLARE reg uuid; other uuid; col uuid; ocol uuid; r1 uuid; r2 uuid; o1 uuid; given int; BEGIN
      INSERT INTO public.team_client_assignment (client_id, team_user_id, assigned_from) SELECT c1, tm, current_date WHERE NOT EXISTS (SELECT 1 FROM public.team_client_assignment WHERE client_id = c1 AND team_user_id = tm); GET DIAGNOSTICS given = ROW_COUNT;
      CREATE TEMP TABLE zz_caps2 ON COMMIT DROP AS SELECT * FROM public.staff_capabilities WHERE user_id = tm;
      DELETE FROM public.staff_capabilities WHERE user_id = tm;
      ${asUser('tm')} ${attempt('reg_team_makes', "INSERT INTO public.registers (name) VALUES ('ZZ mine')")} ${back}
      ${asUser('adm')}
      ${attempt('reg_admin_makes', `reg := public.save_register(NULL, '{"name":"ZZ people","note":"","icon":"list","row_label":"Number","belongs_to":"client","access":"people","everyone_edits":false}', jsonb_build_array(jsonb_build_object('user_id', tm, 'can_edit', false)))`)}
      other := public.save_register(NULL, '{"name":"ZZ admins","note":"","icon":"list","row_label":"Number","belongs_to":"none","access":"admins","everyone_edits":true}', '[]');
      INSERT INTO public.tracker_columns (name, kind, scope, register_id) VALUES ('ZZ Status', 'text', 'register', reg) RETURNING id INTO col;
      ${attempt('reg_same_column_name', "INSERT INTO public.tracker_columns (name, kind, scope, register_id) VALUES ('ZZ Status', 'text', 'register', other) RETURNING id INTO ocol")}
      ${attempt('reg_same_name_twice', "INSERT INTO public.tracker_columns (name, kind, scope, register_id) VALUES ('zz status', 'text', 'register', reg)")}
      ${attempt('reg_column_without_register', "INSERT INTO public.tracker_columns (name, kind, scope) VALUES ('ZZ loose', 'text', 'register')")}
      INSERT INTO public.register_rows (register_id, title, client_id) VALUES (reg, 'one', c1) RETURNING id INTO r1;
      INSERT INTO public.register_rows (register_id, title, client_id) VALUES (reg, 'two', c2) RETURNING id INTO r2;
      INSERT INTO public.register_rows (register_id, title) VALUES (other, 'secret') RETURNING id INTO o1;
      INSERT INTO public.register_values (row_id, column_id, value) VALUES (r1, col, 'a'), (r2, col, 'b'), (o1, ocol, 'c');
      ${attempt('reg_about_kept', `PERFORM public.save_register(reg, '{"name":"ZZ people","note":"","icon":"list","row_label":"Number","belongs_to":"none","access":"people","everyone_edits":false}', '[]')`)}
      ${back}
      ${asUser('tm')}
      ${count('reg_viewer_registers', 'registers', "name LIKE 'ZZ %'")} ${count('reg_viewer_columns', 'tracker_columns', "name = 'ZZ Status'")}
      ${count('reg_viewer_rows', 'register_rows', 'register_id IN (reg, other)')} ${count('reg_viewer_values', 'register_values', 'row_id IN (r1, r2, o1)')}
      ${attempt('reg_viewer_adds', "INSERT INTO public.register_rows (register_id, title, client_id) VALUES (reg, 'x', c1)")}
      ${attempt('reg_viewer_writes', "INSERT INTO public.register_values (row_id, column_id, value) VALUES (r1, col, 'x') ON CONFLICT (row_id, column_id) DO UPDATE SET value = excluded.value")}
      UPDATE public.register_rows SET title = 'x' WHERE id = r1; GET DIAGNOSTICS n = ROW_COUNT; res := res || 'reg_viewer_renamed=' || n || ';';
      ${back}
      UPDATE public.register_people SET can_edit = true WHERE register_id = reg;
      ${asUser('tm')}
      ${attempt('reg_editor_adds', "INSERT INTO public.register_rows (register_id, title, client_id) VALUES (reg, 'y', c1)")}
      ${attempt('reg_editor_adds_other_client', "INSERT INTO public.register_rows (register_id, title, client_id) VALUES (reg, 'y', c2)")}
      ${attempt('reg_editor_adds_no_client', "INSERT INTO public.register_rows (register_id, title) VALUES (reg, 'y')")}
      ${attempt('reg_editor_writes', "INSERT INTO public.register_values (row_id, column_id, value) VALUES (r1, col, 'x') ON CONFLICT (row_id, column_id) DO UPDATE SET value = excluded.value")}
      ${attempt('reg_editor_writes_admins', "INSERT INTO public.register_values (row_id, column_id, value) VALUES (o1, ocol, 'x') ON CONFLICT (row_id, column_id) DO UPDATE SET value = excluded.value")}
      ${attempt('reg_editor_wrong_column', "INSERT INTO public.register_values (row_id, column_id, value) VALUES (r1, ocol, 'x')")}
      ${attempt('reg_editor_moves', 'UPDATE public.register_rows SET client_id = c2 WHERE id = r1')}
      UPDATE public.register_rows SET title = 'one more', is_deleted = true WHERE id = r1; GET DIAGNOSTICS n = ROW_COUNT; res := res || 'reg_editor_bins=' || n || ';';
      ${attempt('reg_editor_writes_in_bin', "INSERT INTO public.register_values (row_id, column_id, value) VALUES (r1, col, 'z') ON CONFLICT (row_id, column_id) DO UPDATE SET value = excluded.value")}
      UPDATE public.register_rows SET is_deleted = false WHERE id = r1; GET DIAGNOSTICS n = ROW_COUNT; res := res || 'reg_editor_restores=' || n || ';';
      ${attempt('reg_editor_deletes', 'DELETE FROM public.register_rows WHERE id = r1')}
      ${count('reg_history', 'register_history', 'row_id = r1')}
      ${attempt('reg_history_written_by_hand', "INSERT INTO public.register_history (row_id, what) VALUES (r1, 'added')")}
      ${back}
      UPDATE public.registers SET is_archived = true WHERE id = reg;
      ${asUser('tm')} ${count('reg_closed_seen', 'registers', "name LIKE 'ZZ %'")} ${back}
      DELETE FROM public.staff_capabilities WHERE user_id = tm;
      INSERT INTO public.staff_capabilities SELECT * FROM zz_caps2;
      IF given > 0 THEN DELETE FROM public.team_client_assignment WHERE client_id = c1 AND team_user_id = tm; END IF;
    END;
  END IF;

  -- Rules. Everything here is undone at the end of the block; only the results stay.
  IF to_regclass('public.rules') IS NULL THEN
    res := res || '${Object.keys(RULE_EXPECTED).map((c) => `${c}=not_applied;`).join('')}';
  ELSE
    DECLARE r uuid; b uuid; bc uuid; tk uuid; t text; BEGIN
      DELETE FROM public.staff_capabilities WHERE user_id = tm;
      DELETE FROM public.collections_access WHERE user_id = tm;
      DELETE FROM public.team_client_assignment WHERE team_user_id = tm;
      INSERT INTO public.team_client_assignment (client_id, team_user_id, assigned_from) VALUES (c1, tm, current_date);
      INSERT INTO public.tally_ledgers (guid, name, group_name, client_id) VALUES ('ZZ-R', 'Ledger R', 'Office Clients', c1);
      INSERT INTO public.tally_bills (ledger_guid, reference, bill_date, due_date, amount) VALUES ('ZZ-R', 'R9', current_date, current_date, 100) RETURNING id INTO b;
      INSERT INTO public.tracker_columns (name, kind, scope) VALUES ('ZZ rule column', 'text', 'bill') RETURNING id INTO bc;
      INSERT INTO public.tasks (client_id, title, assigned_to) VALUES (c2, 'ZZ rule task', adm) RETURNING id INTO tk;
      ${asUser('tm')} ${attempt('rule_team_makes', "INSERT INTO public.rules (name, source, definition) VALUES ('ZZ', 'tasks', '{}')")} ${back}
      ${asUser('adm')}
      ${attempt('rule_admin_makes', "INSERT INTO public.rules (name, source, definition, is_on, on_since) VALUES ('ZZ', 'tasks', '{}', true, now()) RETURNING id INTO r")}
      ${attempt('rule_admin_odd_source', "INSERT INTO public.rules (name, source, definition) VALUES ('ZZ', 'payroll', '{}')")}
      ${attempt('rule_admin_deletes', 'DELETE FROM public.rules')}
      ${attempt('rule_admin_writes_log', "INSERT INTO public.rule_hits (rule_id, record_key, record_label, mark) VALUES (r, 'y', 'y', 'y')")}
      ${attempt('rule_admin_deletes_log', 'DELETE FROM public.rule_hits')}
      SELECT string_agg(CASE WHEN w = tm THEN 'team' ELSE 'admin' END, '+') INTO t FROM public.people_who_see('tasks', tk::text, ARRAY[tm, adm]) w; res := res || 'rule_admin_asks_who=' || coalesce(t, 'nobody') || ';';
      res := res || 'rule_admin_after=' || CASE WHEN auth.uid() = adm AND current_user = 'authenticated' THEN 'same' ELSE 'changed' END || ';';
      ${back}
      ${asUser('tm')} ${attempt('rule_team_asks_who', "PERFORM public.people_who_see('tasks', tk::text, ARRAY[tm])")} ${attempt('rule_team_writes_log', "INSERT INTO public.rule_hits (rule_id, record_key, record_label, mark) VALUES (r, 'z', 'z', 'z')")} ${count('rule_team_reads', 'rules')} ${count('rule_team_reads_log', 'rule_hits')} ${back}
      PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true); SET LOCAL ROLE service_role;
      ${attempt('rule_job_logs', "INSERT INTO public.rule_hits (rule_id, record_key, record_label, mark) VALUES (r, 'x', 'x', 'x')")}
      ${attempt('rule_job_same_twice', "INSERT INTO public.rule_hits (rule_id, record_key, record_label, mark) VALUES (r, 'x', 'x', 'x')")}
      ${attempt('rule_job_notes_seen', "INSERT INTO public.rule_seen (rule_id, record_key, value) VALUES (r, 'x', 'x')")}
      ${attempt('rule_job_notes_run', "INSERT INTO public.rule_runs (rule_id) VALUES (r)")}
      ${attempt('rule_job_own_bill_column', "INSERT INTO public.bill_values (ledger_guid, reference, column_id, value) VALUES ('ZZ-R', 'R9', bc, 'x')")}
      ${attempt('rule_job_next_call', "INSERT INTO public.bill_tracking (ledger_guid, reference, client_id, next_follow_up_date) VALUES ('ZZ-R', 'R9', c1, current_date)")}
      ${attempt('rule_job_bill_event', "INSERT INTO public.bill_events (ledger_guid, reference, client_id, event_type, occurred_on, performed_by, data) VALUES ('ZZ-R', 'R9', c1, 'note', current_date, adm, '{}')")}
      ${attempt('rule_job_task', "UPDATE public.tasks SET due_date = current_date WHERE id = tk; INSERT INTO public.task_activity (task_id, action, field_name) VALUES (tk, 'rule_updated', 'due_date')")}
      SELECT string_agg(CASE WHEN w = tm THEN 'team' ELSE 'admin' END, '+' ORDER BY CASE WHEN w = tm THEN 2 ELSE 1 END) INTO t FROM public.people_who_see('clients', c1::text, ARRAY[tm, adm]) w; res := res || 'rule_who_own_client=' || coalesce(t, 'nobody') || ';';
      SELECT string_agg(CASE WHEN w = tm THEN 'team' ELSE 'admin' END, '+' ORDER BY CASE WHEN w = tm THEN 2 ELSE 1 END) INTO t FROM public.people_who_see('clients', c2::text, ARRAY[tm, adm]) w; res := res || 'rule_who_other_client=' || coalesce(t, 'nobody') || ';';
      SELECT string_agg(CASE WHEN w = tm THEN 'team' ELSE 'admin' END, '+' ORDER BY CASE WHEN w = tm THEN 2 ELSE 1 END) INTO t FROM public.people_who_see('tasks', tk::text, ARRAY[tm, adm]) w; res := res || 'rule_who_task=' || coalesce(t, 'nobody') || ';';
      SELECT string_agg(CASE WHEN w = tm THEN 'team' ELSE 'admin' END, '+' ORDER BY CASE WHEN w = tm THEN 2 ELSE 1 END) INTO t FROM public.people_who_see('bills', b::text, ARRAY[tm, adm]) w; res := res || 'rule_who_bill_none=' || coalesce(t, 'nobody') || ';';
      res := res || 'rule_role_after=' || current_user || ';';
      ${back}
      INSERT INTO public.collections_access (user_id, scope, client_id, granted_by) VALUES (tm, 'client', c1, prime);
      INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'collections.view', adm);
      SET LOCAL ROLE service_role;
      SELECT string_agg(CASE WHEN w = tm THEN 'team' ELSE 'admin' END, '+' ORDER BY CASE WHEN w = tm THEN 2 ELSE 1 END) INTO t FROM public.people_who_see('bills', b::text, ARRAY[tm, adm]) w; res := res || 'rule_who_bill_viewer=' || coalesce(t, 'nobody') || ';';
      SELECT string_agg(CASE WHEN w = tm THEN 'team' ELSE 'admin' END, '+' ORDER BY CASE WHEN w = tm THEN 2 ELSE 1 END) INTO t FROM public.people_who_see('bill_change', b::text, ARRAY[tm, adm]) w; res := res || 'rule_who_bill_viewer_changes=' || coalesce(t, 'nobody') || ';';
      ${back}
      RAISE EXCEPTION USING errcode = 'ZZ001', message = 'undo';
    EXCEPTION WHEN SQLSTATE 'ZZ001' THEN NULL; END;
  END IF;

  -- X. the billing sheet: own columns, saving without overwriting, and the Tally steps with values in place
  IF to_regprocedure('public.save_bill_row(text,text,jsonb,jsonb,jsonb,jsonb)') IS NULL THEN
    res := res || '${SHEET_CHECKS.map((c) => `${c}=not_applied;`).join('')}';
  ELSE
    DECLARE col uuid; fcol uuid; vw uuid; pv uuid; BEGIN
      INSERT INTO public.tally_ledgers (guid, name, group_name, client_id) VALUES ('ZZ-S', 'Ledger S', 'Office Clients', c1), ('ZZ-T', 'Ledger T', 'Office Clients', c2);
      INSERT INTO public.tally_bills (ledger_guid, reference, bill_date, due_date, amount) VALUES ('ZZ-S', 'S1', current_date, current_date, 100), ('ZZ-T', 'T1', current_date, current_date, 200);
      INSERT INTO public.tracker_columns (name, kind, scope) VALUES ('ZZ remark', 'text', 'bill') RETURNING id INTO col;
      INSERT INTO public.tracker_columns (name, kind, scope, formula) VALUES ('ZZ worked out', 'amount', 'bill', '1+1') RETURNING id INTO fcol;
      INSERT INTO public.bill_values (ledger_guid, reference, column_id, value) VALUES ('ZZ-T', 'T1', col, 'other client');
      ${attempt('sheet_same_name_as_tracker', "INSERT INTO public.tracker_columns (name, kind, scope) VALUES ('Bill amount', 'amount', 'bill')")}
      ${attempt('sheet_same_name_twice', "INSERT INTO public.tracker_columns (name, kind, scope) VALUES ('zz REMARK', 'text', 'bill')")}
      DELETE FROM public.collections_access WHERE user_id = tm;
      DELETE FROM public.staff_capabilities WHERE user_id = tm AND capability LIKE 'collections.%';
      INSERT INTO public.collections_access (user_id, scope, client_id, granted_by) VALUES (tm, 'client', c1, prime);
      INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'collections.manage', prime);
      ${asUser('tm')}
      ${attempt('sheet_team_adds_column', "INSERT INTO public.tracker_columns (name, kind, scope) VALUES ('ZZ team', 'text', 'bill')")}
      BEGIN res := res || 'sheet_save_granted=' || (public.save_bill_row('ZZ-S', 'S1', '{"tracking":{"next_follow_up_date":null},"values":{}}',
        jsonb_build_object('next_follow_up_date', current_date + 2), jsonb_build_object(col, 'first'), jsonb_build_array(jsonb_build_object('event_type', 'note', 'occurred_on', current_date, 'data', '{"sheet":"zz"}'::jsonb)))->>'status') || ';';
      EXCEPTION WHEN OTHERS THEN res := res || 'sheet_save_granted=' || translate(sqlerrm, ';"=', ', :') || ';'; END;
      ${count('sheet_values_seen', 'bill_values', "ledger_guid LIKE 'ZZ-%' AND value = 'first'")}
      ${count('sheet_other_client_reads', 'bill_values', "ledger_guid = 'ZZ-T'")}
      ${count('sheet_history_seen', 'bill_value_history', "ledger_guid = 'ZZ-S' AND old_value IS NULL AND new_value = 'first' AND changed_by = tm")}
      ${count('sheet_tracking_saved', 'bill_tracking', "ledger_guid = 'ZZ-S' AND next_follow_up_date = current_date + 2")}
      ${count('sheet_event_saved', 'bill_events', "ledger_guid = 'ZZ-S' AND performed_by = tm AND data ? 'sheet'")}
      res := res || 'sheet_clash_value=' || (public.save_bill_row('ZZ-S', 'S1', '{"tracking":{},"values":{}}', '{}', jsonb_build_object(col, 'late'), '[]')->>'status') || ';';
      res := res || 'sheet_clash_tracking=' || (public.save_bill_row('ZZ-S', 'S1', '{"tracking":{"next_follow_up_date":null},"values":{}}', jsonb_build_object('next_follow_up_date', current_date + 9), '{}', '[]')->>'status') || ';';
      ${count('sheet_clash_kept', 'bill_values', "ledger_guid = 'ZZ-S' AND value = 'first'")}
      ${attempt('sheet_save_other', "PERFORM public.save_bill_row('ZZ-T', 'T1', '{\"tracking\":{},\"values\":{}}', '{}', jsonb_build_object(col, 'x'), '[]')")}
      ${attempt('sheet_direct_other', "INSERT INTO public.bill_values (ledger_guid, reference, column_id, value) VALUES ('ZZ-T', 'T1', fcol, 'x')")}
      UPDATE public.bill_values SET value = 'second' WHERE ledger_guid = 'ZZ-S';
      ${count('sheet_direct_logged', 'bill_value_history', "ledger_guid = 'ZZ-S'")}
      ${attempt('sheet_history_forged', "INSERT INTO public.bill_value_history (ledger_guid, reference, column_id, new_value, changed_by) VALUES ('ZZ-S', 'S1', col, 'x', adm)")}
      ${attempt('sheet_history_edited', "UPDATE public.bill_value_history SET new_value = 'x' WHERE ledger_guid = 'ZZ-S'")}
      ${attempt('sheet_unknown_field', "PERFORM public.save_bill_row('ZZ-S', 'S1', '{\"tracking\":{\"client_id\":null},\"values\":{}}', '{\"client_id\":null}', '{}', '[]')")}
      ${attempt('sheet_formula_value', "PERFORM public.save_bill_row('ZZ-S', 'S1', '{\"tracking\":{},\"values\":{}}', '{}', jsonb_build_object(fcol, '5'), '[]')")}
      -- Every follow-up field and every kind of history entry, on a bill that already has a tracking row.
      res := res || 'sheet_all_fields=' || (public.save_bill_row('ZZ-S', 'S1',
        jsonb_build_object('tracking', jsonb_build_object('assigned_to', null, 'sent_on', null, 'promise_date', null, 'promise_amount', null, 'next_follow_up_date', current_date + 2), 'values', '{}'::jsonb),
        jsonb_build_object('assigned_to', tm, 'sent_on', current_date, 'promise_date', current_date + 5, 'promise_amount', 60.5, 'next_follow_up_date', current_date + 3), '{}',
        jsonb_build_array(jsonb_build_object('event_type', 'assign', 'occurred_on', current_date, 'data', jsonb_build_object('edit', 'zz1')), jsonb_build_object('event_type', 'sent', 'occurred_on', current_date, 'channel', 'other', 'data', '{}'::jsonb),
          jsonb_build_object('event_type', 'promise', 'occurred_on', current_date, 'promise_date', current_date + 5, 'promise_amount', 60.5, 'data', '{}'::jsonb)))->>'status') || ';';
      ${count('sheet_all_fields_seen', 'bill_tracking', "ledger_guid = 'ZZ-S' AND assigned_to = tm AND sent_on = current_date AND promise_date = current_date + 5 AND promise_amount = 60.5 AND next_follow_up_date = current_date + 3")}
      ${count('sheet_all_events', 'bill_events', "ledger_guid = 'ZZ-S' AND event_type IN ('assign', 'sent', 'promise') AND performed_by = tm")}
      -- 60.5 as the browser holds it is the 60.50 the table keeps.
      res := res || 'sheet_same_again=' || (public.save_bill_row('ZZ-S', 'S1', '{"tracking":{"promise_amount":60.5},"values":{}}', '{"promise_amount":60}', '{}', '[]')->>'status') || ';';
      res := res || 'sheet_promise_cleared=' || (public.save_bill_row('ZZ-S', 'S1', jsonb_build_object('tracking', jsonb_build_object('promise_date', current_date + 5, 'promise_amount', 60), 'values', '{}'::jsonb), '{"promise_date":null,"promise_amount":null}', '{}', '[]')->>'status') || ';';
      res := res || 'sheet_undo=' || (public.save_bill_row('ZZ-S', 'S1', jsonb_build_object('tracking', jsonb_build_object('assigned_to', tm, 'sent_on', current_date), 'values', '{}'::jsonb), '{"assigned_to":null,"sent_on":null}', '{}',
        jsonb_build_array(jsonb_build_object('event_type', 'note', 'occurred_on', current_date, 'data', '{"undo":"sheet"}'::jsonb)))->>'status') || ';';
      ${count('sheet_undo_seen', 'bill_tracking', "ledger_guid = 'ZZ-S' AND assigned_to IS NULL AND sent_on IS NULL AND promise_date IS NULL AND promise_amount IS NULL")}
      res := res || 'sheet_value_cleared=' || (public.save_bill_row('ZZ-S', 'S1', jsonb_build_object('tracking', '{}'::jsonb, 'values', jsonb_build_object(col, 'second')), '{}', jsonb_build_object(col, null), '[]')->>'status') || ';';
      ${count('sheet_value_gone', 'bill_values', "ledger_guid = 'ZZ-S'")}
      INSERT INTO public.bill_values (ledger_guid, reference, column_id, value) VALUES ('ZZ-S', 'S1', col, 'second');
      INSERT INTO public.saved_views (owner_id, scope, name, is_shared) VALUES (tm, 'billing', 'ZZ shared', true) RETURNING id INTO vw;
      INSERT INTO public.saved_views (owner_id, scope, name) VALUES (tm, 'billing', 'ZZ private') RETURNING id INTO pv;
      ${attempt('sheet_default_by_team', 'UPDATE public.saved_views SET is_default = true WHERE id = vw')}
      ${back}
      ${asUser('adm')}
      ${attempt('sheet_default_private', "PERFORM public.set_default_view('billing', pv)")}
      ${attempt('sheet_default_by_admin', "PERFORM public.set_default_view('billing', vw)")}
      ${back}
      UPDATE public.staff_capabilities SET capability = 'collections.view' WHERE user_id = tm AND capability = 'collections.manage';
      ${asUser('tm')}
      ${count('sheet_view_only_reads', 'bill_values', "ledger_guid = 'ZZ-S'")}
      ${attempt('sheet_view_only_save', "PERFORM public.save_bill_row('ZZ-S', 'S1', '{\"tracking\":{},\"values\":{}}', '{}', '{}', '[]')")}
      ${back}
      DELETE FROM public.staff_capabilities WHERE user_id = tm AND capability LIKE 'collections.%';
      ${asUser('tm')}
      ${count('sheet_no_capability_reads', 'bill_values', "ledger_guid = 'ZZ-S'")}
      ${back}
      -- What a sync does, as the super admin it runs for.
      ${asUser('prime')}
      ${attempt('sheet_tally_upsert', "INSERT INTO public.tally_bills (ledger_guid, reference, bill_date, due_date, amount, status, cleared_on, last_seen_at) VALUES ('ZZ-S', 'S1', current_date, current_date, 60, 'open', NULL, now()) ON CONFLICT (ledger_guid, reference) DO UPDATE SET amount = excluded.amount, status = excluded.status, cleared_on = excluded.cleared_on, last_seen_at = excluded.last_seen_at")}
      ${count('sheet_tally_amount', 'tally_bills', "ledger_guid = 'ZZ-S' AND amount = 60 AND original_amount = 100")}
      SELECT public.tally_mark_bills_cleared(jsonb_build_array(jsonb_build_object('ledger_guid', 'ZZ-S', 'reference', 'S1', 'cleared_on', current_date))) INTO n; res := res || 'sheet_tally_cleared=' || n || ';';
      ${attempt('sheet_cleared_save', "PERFORM public.save_bill_row('ZZ-S', 'S1', '{\"tracking\":{},\"values\":{}}', '{}', '{}', '[]')")}
      ${count('sheet_values_after_clear', 'bill_values', "ledger_guid = 'ZZ-S' AND value = 'second'")}
      UPDATE public.tally_bills SET status = 'open', cleared_on = NULL WHERE ledger_guid = 'ZZ-S';
      ${count('sheet_tally_reopened', 'tally_bills', "ledger_guid = 'ZZ-S' AND status = 'open'")}
      UPDATE public.tally_ledgers SET client_id = c2 WHERE guid = 'ZZ-S';
      ${back}
      INSERT INTO public.staff_capabilities (user_id, capability, granted_by) VALUES (tm, 'collections.view', prime);
      ${asUser('tm')}
      ${count('sheet_after_relink_old', 'bill_values', "ledger_guid = 'ZZ-S'")}
      ${back}
      UPDATE public.collections_access SET client_id = c2 WHERE user_id = tm;
      ${asUser('tm')}
      ${count('sheet_after_relink', 'bill_values', "ledger_guid = 'ZZ-S'")}
      ${back}
      DELETE FROM public.staff_capabilities WHERE user_id = tm AND capability LIKE 'collections.%';
    END;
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
    ...SHEET_EXPECTED, ...EVERY_SHEET_EXPECTED, ...SETTINGS_EXPECTED, ...REGISTER_EXPECTED, ...RULE_EXPECTED,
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
  ...TRACKER_EXPECTED, ...GST_EXPECTED,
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
