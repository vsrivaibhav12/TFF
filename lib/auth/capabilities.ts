/**
 * Closed list of named capabilities (v3).
 * This file is NOT marked server-only so it can be imported by client components.
 *
 * v3 changes:
 * - Added tasks.delete (was removed in v2 but needed for action-layer gating)
 * - Added workdone.manage (separated from tasks.complete)
 * - Removed dead capabilities with zero enforcement: documents.upload, documents.delete,
 *   labels.view, custom_fields.view, billing.view, compliance_rules.view, payroll.view
 * - Nov 2026: removed documents.view (never enforced) and promote_to_admin (only a super admin promotes or demotes admins)
 * - Dec 2026: removed staff.manage, staff.grant_capabilities (only admins manage staff and grants: no screen or action ever let a team member use them),
 *   compliance.view, compliance.enter, manage_compliance_rules (the old compliance calendar is retired) and manage_custom_fields (no screen)
 * - Nov 2026: removed capabilities for deleted modules (notices, hearings, queries, BizLens, vCFO, insights, payroll, client portal)
 * - tasks.view remains the read-all tasks capability (enforced in pages + RLS)
 */
export const ALL_CAPABILITIES = [
  // Clients
  'clients.read.all', 'clients.create', 'clients.edit', 'clients.delete',
  'clients.assign_team',

  // Services catalogue
  'services.view', 'services.manage', 'services.assign',

  // Vault
  'dsc.view', 'dsc.manage',
  'credentials.view', 'credentials.manage',

  // Tasks
  'tasks.view', 'tasks.create', 'tasks.edit', 'tasks.assign', 'tasks.complete', 'tasks.delete',

  // Compliance
  'compliance.generate_tasks',

  // Payroll / HR / approvals
  'attendance.view_all', 'attendance.approve', 'leave.approve', 'permission.approve',

  // Audit
  'audit.view',

  // Billing / settings
  'manage_billing_entities',
  'manage_labels',

  // Collections (money owed to the firm, from Tally)
  'collections.view', 'collections.manage',

  // Work tracking
  'workdone.manage',
  'view_workdone_reports',
  // Admin meta
  'verify_tasks',
] as const;

export type Capability = typeof ALL_CAPABILITIES[number];

/** The screen-by-screen groups used everywhere capabilities are shown. Order is the order on screen. */
export const CAPABILITY_AREAS = [
  { key: 'Clients', blurb: 'Who the person can see and change in the client list.' },
  { key: 'Tasks', blurb: 'Working on, creating and checking the firm\'s tasks.' },
  { key: 'Work done', blurb: 'Logging time and work against clients and tasks.' },
  { key: 'Compliance deadlines', blurb: 'Creating tasks in bulk from a due date.' },
  { key: 'Services', blurb: 'The list of services the firm offers and who is on which service.' },
  { key: 'Billing and outstanding', blurb: 'Money clients owe, follow-ups and payments received.' },
  { key: 'DSC and credentials', blurb: 'Digital signature certificates and stored portal logins.' },
  { key: 'Attendance and leave (for others)', blurb: 'Looking at and approving other people\'s attendance, leave and permissions.' },
  { key: 'Reports and audit', blurb: 'Firm-wide reports and the record of who changed what.' },
  { key: 'Settings', blurb: 'Firm set-up screens.' },
] as const;
export type CapabilityArea = (typeof CAPABILITY_AREAS)[number]['key'];

export interface CapabilityMeta {
  /** What the person would call it. */
  label: string;
  /** One plain sentence. */
  description: string;
  /** Where it sits on the screen: one of CAPABILITY_AREAS. Also the grouping used in role templates. */
  category: CapabilityArea;
  /** Concrete things it lets the person do. */
  allows: string[];
  /** What the person sees or loses without it. */
  without: string;
  /** Other access this one is not useful without. */
  needs?: Capability[];
}

/**
 * Plain-language details for every capability. Keep these accurate: they are what an admin reads when deciding what to grant.
 * Admins hold every capability; these apply to team members only.
 */
export const CAPABILITY_DETAILS: Record<Capability, CapabilityMeta> = {
  // Clients
  'clients.read.all': {
    label: 'See every client',
    description: 'Open the Clients list and any client profile.',
    category: 'Clients',
    allows: ['See the Clients menu and open client profiles', 'Search clients from anywhere'],
    without: 'No Clients menu. They still see clients they are assigned to inside their own tasks.',
  },
  'clients.create': {
    label: 'Add clients',
    description: 'Create new clients and import a client list.',
    category: 'Clients',
    allows: ['Add a client', 'Import clients from a spreadsheet'],
    without: 'No Add client or Import buttons.',
    needs: ['clients.read.all'],
  },
  'clients.edit': {
    label: 'Edit clients',
    description: 'Change a client\'s details, contacts, PAN and GSTIN.',
    category: 'Clients',
    allows: ['Edit a client profile', 'Change contacts, PAN, GSTIN and other details'],
    without: 'Client profiles are read-only.',
    needs: ['clients.read.all'],
  },
  'clients.delete': {
    label: 'Delete clients',
    description: 'Remove a client from the list.',
    category: 'Clients',
    allows: ['Delete a client (it is hidden, not erased, and the action is recorded)'],
    without: 'No Delete option on clients.',
    needs: ['clients.read.all'],
  },
  'clients.assign_team': {
    label: 'Assign staff to clients',
    description: 'Choose which team members look after which client.',
    category: 'Clients',
    allows: ['Set the lead and associates on a client'],
    without: 'Client team is read-only.',
    needs: ['clients.read.all'],
  },

  // Tasks
  'tasks.view': {
    label: 'See all tasks',
    description: 'See every task in the firm, not only the ones given to them.',
    category: 'Tasks',
    allows: ['See all tasks and the Inbox', 'Search tasks and open any task', 'Export task lists'],
    without: 'They see only tasks assigned to them or that they review, and no Inbox.',
  },
  'tasks.complete': {
    label: 'Work on tasks',
    description: 'Tick checklist steps, move a task along and mark it done.',
    category: 'Tasks',
    allows: ['Tick task steps', 'Change status to in progress or completed'],
    without: 'They can open a task but not tick steps or finish it.',
  },
  'tasks.create': {
    label: 'Create tasks',
    description: 'Create tasks one by one, in bulk, or from a spreadsheet.',
    category: 'Tasks',
    allows: ['Add a task', 'Bulk create', 'Import tasks'],
    without: 'No New task, Bulk create or Import buttons.',
  },
  'tasks.edit': {
    label: 'Edit tasks',
    description: 'Change a task\'s details, dates, priority, period and labels.',
    category: 'Tasks',
    allows: ['Change title, due date, priority, period, sub-service and template', 'Flag tasks and set custom fields'],
    without: 'Task details are read-only.',
  },
  'tasks.assign': {
    label: 'Assign tasks',
    description: 'Give a task to someone and choose its reviewer.',
    category: 'Tasks',
    allows: ['Assign and reassign tasks', 'Set the reviewer'],
    without: 'The assignee and reviewer cannot be changed.',
  },
  'tasks.delete': {
    label: 'Delete tasks',
    description: 'Remove tasks.',
    category: 'Tasks',
    allows: ['Delete one or many tasks (they are hidden, not erased)'],
    without: 'No Delete option on tasks.',
  },
  'verify_tasks': {
    label: 'Verify finished tasks',
    description: 'Check and sign off tasks that other people completed.',
    category: 'Tasks',
    allows: ['Sign off a finished task, or send it back with a reason (not their own work)', 'See finished tasks to check on Home and in Tasks'],
    without: 'Completed tasks stay unverified from their side.',
    needs: ['tasks.view'],
  },

  // Work done
  'workdone.manage': {
    label: 'Log work done',
    description: 'Record time and work against a client or task, including with the timer.',
    category: 'Work done',
    allows: ['Add, edit and delete their own work-done entries', 'Use the timer in the top bar', 'See the Work done menu'],
    without: 'No Work done menu, and the timer and Log work buttons are refused.',
  },
  'view_workdone_reports': {
    label: 'See everyone\'s work done',
    description: 'View time and work logged by the whole team, with the reports built on it.',
    category: 'Work done',
    allows: ['See work-done entries of every person', 'Open the work-done, service-wise, group-wise and pending-billing reports'],
    without: 'They see only their own work-done entries and no team reports.',
  },

  // Compliance
  'compliance.generate_tasks': {
    label: 'Create tasks from deadlines',
    description: 'Pick a compliance deadline and create and assign tasks for every client on it.',
    category: 'Compliance deadlines',
    allows: ['Open Deadline tasks and Compliance', 'Create tasks for all linked clients at once', 'Get the reminder when clients still lack tasks'],
    without: 'No Compliance or Deadline tasks menu. Only a super admin can grant this.',
  },

  // Services
  'services.view': {
    label: 'See services',
    description: 'Browse the service list, sub-services and their steps.',
    category: 'Services',
    allows: ['Open the Services menu', 'Read services, sub-services and SOPs'],
    without: 'No Services menu.',
  },
  'services.assign': {
    label: 'Put clients on services',
    description: 'Choose which services the firm handles for a client.',
    category: 'Services',
    allows: ['Add or remove a service for a client', 'Create tasks for a client from its services'],
    without: 'A client\'s services cannot be changed.',
  },
  'services.manage': {
    label: 'Edit the service list',
    description: 'Create and change services, sub-services, steps and task templates.',
    category: 'Services',
    allows: ['Add and edit services and sub-services', 'Edit SOPs and task templates', 'Review period settings'],
    without: 'The service list is read-only.',
    needs: ['services.view'],
  },

  // Billing
  'collections.view': {
    label: 'See outstanding bills',
    description: 'See what clients owe, ageing, open bills and follow-up history, for the clients chosen below.',
    category: 'Billing and outstanding',
    allows: ['Open Billing', 'See bills, ageing and history for the clients and groups they have been given'],
    without: 'No Billing menu. Which clients they can see is set in "Billing access" on this page.',
  },
  'collections.manage': {
    label: 'Follow up on bills',
    description: 'Record bills sent, follow-ups, promises and payments received.',
    category: 'Billing and outstanding',
    allows: ['Log follow-ups and promises', 'Record payments, including part payments', 'Reassign or close a follow-up'],
    without: 'Billing is read-only.',
    needs: ['collections.view'],
  },
  'manage_billing_entities': {
    label: 'Edit billing entities',
    description: 'Maintain the firm\'s billing organisations and their GSTINs.',
    category: 'Billing and outstanding',
    allows: ['Add and edit billing entities in Settings'],
    without: 'Billing entities are read-only.',
  },

  // Vault
  'dsc.view': {
    label: 'See DSC records',
    description: 'View digital signature certificates and when they expire.',
    category: 'DSC and credentials',
    allows: ['Open DSC', 'See expiry dates and holders'],
    without: 'No DSC menu.',
  },
  'dsc.manage': {
    label: 'Edit DSC records',
    description: 'Add, renew and update certificates and their documents.',
    category: 'DSC and credentials',
    allows: ['Add and renew DSC records', 'Upload certificate files'],
    without: 'DSC records are read-only.',
    needs: ['dsc.view'],
  },
  'credentials.view': {
    label: 'See stored logins',
    description: 'See which portals have saved logins. Passwords stay hidden.',
    category: 'DSC and credentials',
    allows: ['Open Credentials', 'See usernames and portals, not passwords'],
    without: 'No Credentials menu.',
  },
  'credentials.manage': {
    label: 'Edit and reveal passwords',
    description: 'Add or change logins and reveal a saved password. Every reveal is recorded.',
    category: 'DSC and credentials',
    allows: ['Add and edit saved logins', 'Reveal a password'],
    without: 'Passwords cannot be revealed or changed.',
    needs: ['credentials.view'],
  },

  // Attendance and leave for others
  'attendance.view_all': {
    label: 'See everyone\'s attendance',
    description: 'View the attendance of all staff, not only their own.',
    category: 'Attendance and leave (for others)',
    allows: ['See the All staff tab on Attendance', 'Open the attendance report'],
    without: 'They see only their own attendance (and their direct reports\').',
  },
  'attendance.approve': {
    label: 'Approve attendance',
    description: 'Approve or reject attendance corrections and weekly timesheets.',
    category: 'Attendance and leave (for others)',
    allows: ['Approve or reject weekly timesheets', 'Approve attendance corrections'],
    without: 'Their timesheet approvals list stays empty (unless they manage people directly).',
  },
  'leave.approve': {
    label: 'Approve leave',
    description: 'Approve or reject leave requests.',
    category: 'Attendance and leave (for others)',
    allows: ['See pending leave requests', 'Approve or reject them'],
    without: 'They can request leave but cannot approve anyone\'s.',
  },
  'permission.approve': {
    label: 'Approve permissions',
    description: 'Approve or reject short-leave and on-duty requests.',
    category: 'Attendance and leave (for others)',
    allows: ['See pending permission and OD requests', 'Approve or reject them'],
    without: 'They can ask for permission but cannot approve anyone\'s.',
  },

  // Reports and audit
  'audit.view': {
    label: 'See the audit log',
    description: 'See who changed what, including access and data changes.',
    category: 'Reports and audit',
    allows: ['Open Audit', 'Open the firm reports page', 'Export audit data'],
    without: 'No Audit menu.',
  },

  // Settings
  'manage_labels': {
    label: 'Edit labels and custom fields',
    description: 'Create and change task labels and custom fields.',
    category: 'Settings',
    allows: ['Open Labels in Settings', 'Add and edit labels and custom fields'],
    without: 'Labels cannot be created or changed.',
  },
};

/** Things every team member can do with no access granted at all. Shown on the access screen so nobody wonders. */
export const ALWAYS_INCLUDED: Array<{ label: string; detail: string }> = [
  { label: 'Check in and check out', detail: 'Mark their own attendance each day.' },
  { label: 'Ask for leave and permission', detail: 'Send leave (including half days) and short-leave requests, and see their own history.' },
  { label: 'Submit their weekly timesheet', detail: 'For approval by their manager.' },
  { label: 'Read their own payslips', detail: 'Once a month has been finalised.' },
  { label: 'See their own tasks', detail: 'Tasks given to them or that they review, and the clients on those tasks.' },
  { label: 'Set their notifications', detail: 'Choose which emails and alerts they get.' },
];

/** A capability that is on while something it depends on is off. Used to warn on the access screen. */
export function missingPrerequisites(selected: ReadonlySet<string>, cap: Capability): Capability[] {
  return (CAPABILITY_DETAILS[cap].needs ?? []).filter((n) => !selected.has(n));
}

/** The words for a missing capability, for error messages. */
export function capabilityLabel(cap: string): string {
  return (CAPABILITY_DETAILS as Record<string, CapabilityMeta | undefined>)[cap]?.label ?? cap;
}

/** What a person reads when access is missing: the access in plain words and who to ask. */
export function denialMessage(capability: string | readonly string[]): string {
  const names = (Array.isArray(capability) ? capability : [capability]).map((c) => `"${capabilityLabel(c as string)}"`).join(' or ');
  return `You do not have the ${names} access for this. Ask an admin to grant it.`;
}
