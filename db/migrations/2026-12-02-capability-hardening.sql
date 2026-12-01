-- Capability hardening.
--   1. attendance.view_all really limits who reads other people's attendance (the old policy let every team member read all of it).
--   2. A team member can no longer write staff profiles or capability grants, whatever they have been granted. Only admins manage staff
--      and grants; the capabilities staff.manage and staff.grant_capabilities are gone from the app.
--   3. Capabilities that no longer exist, and old stray names in the role templates, are removed so they cannot linger.
--   4. A role template can hold a capability once.

-- 1. Attendance: your own rows, your direct reports (policy attendance_direct_reports), everyone for an approver or a holder of
--    attendance.view_all (their own policies), and admins.
drop policy if exists attendance_own_view on public.attendance_logs;
create policy attendance_own_view on public.attendance_logs for select to authenticated
  using (user_id = (select auth.uid()) or (select public.current_user_role()) = 'admin');

-- 2. Staff and grants are managed by admins only.
drop policy if exists staff_caps_team_grant on public.staff_capabilities;
drop policy if exists users_profile_team_manage on public.users_profile;

-- 3. Remove retired capabilities from grants and templates.
delete from public.staff_capabilities where capability in (
  'staff.manage', 'staff.grant_capabilities', 'compliance.view', 'compliance.enter', 'manage_compliance_rules', 'manage_custom_fields',
  'billing.view', 'compliance_rules.view', 'custom_fields.view', 'documents.delete', 'documents.upload', 'documents.view',
  'labels.view', 'payroll.view', 'promote_to_admin', 'collections.reports'
);
delete from public.staff_role_template_capabilities where capability in (
  'staff.manage', 'staff.grant_capabilities', 'compliance.view', 'compliance.enter', 'manage_compliance_rules', 'manage_custom_fields',
  'billing.view', 'compliance_rules.view', 'custom_fields.view', 'documents.delete', 'documents.upload', 'documents.view',
  'labels.view', 'payroll.view', 'promote_to_admin', 'collections.reports'
);

-- 4. One row per capability in a template.
delete from public.staff_role_template_capabilities a
  using public.staff_role_template_capabilities b
  where a.template_id = b.template_id and a.capability = b.capability and a.id > b.id;
create unique index if not exists staff_role_template_capabilities_unique
  on public.staff_role_template_capabilities (template_id, capability);

-- 5. Tasks: tasks.view is the read-all capability, and holding assign, create, edit or complete no longer reads every task.
--    A team member still reads tasks of clients they are assigned to, tasks assigned to or reviewed by them, and tasks they are a
--    co-assignee on (task_assignees). Everyone who works on tasks today holds tasks.view, so nobody loses access.
drop policy if exists tasks_team_view on public.tasks;
create policy tasks_team_view on public.tasks for select to authenticated
  using (
    (select public.current_user_role()) = 'team'
    and (
      client_id in (select client_id from public.team_client_assignment where team_user_id = (select auth.uid()))
      or assigned_to = (select auth.uid())
      or reviewer_id = (select auth.uid())
      or exists (select 1 from public.task_assignees ta where ta.task_id = tasks.id and ta.user_id = (select auth.uid()))
      or (select public.user_has_capability('tasks.view'))
    )
  );
