export interface Task {
  id: string;
  task_number?: string | null;
  title: string;
  description?: string | null;
  status: string;
  priority: string;
  due_date?: string | null;
  period_year?: number | null;
  period_month?: number | null;
  period_quarter?: number | null;
  period_key?: string | null;
  gst_registration_id?: string | null;
  client_gst_registrations?: { gstin: string; label: string | null } | null;
  assigned_to?: string | null;
  reviewer_id?: string | null;
  client_id: string;
  sub_service_id?: string | null;
  task_template_id?: string | null;
  is_billable?: boolean;
  bill_reference?: string | null;
  bill_amount?: number | null;
  arn_reference?: string | null;
  is_arn_client_visible?: boolean;
  is_blocked_on_client?: boolean;
  is_stuck?: boolean;
  stuck_reason_code?: string | null;
  stuck_reason_note?: string | null;
  is_verified?: boolean;
  verification_status?: string | null;
  verification_note?: string | null;
  created_date?: string | null;
  started_date?: string | null;
  completed_date?: string | null;
  assignees?: { id: string; full_name: string }[];
  reviewers?: { id: string; full_name: string }[];
  assignee?: { id: string; full_name: string } | null;
  reviewer?: { id: string; full_name: string } | null;
  sub_services?: { name: string; services?: { name?: string | null } | null } | null;
  clients?: { business_name?: string | null } | null;
}

export interface Activity {
  id: string;
  action: string;
  created_at: string;
  field_name?: string | null;
  old_value?: string | null;
  new_value?: string | null;
  users_profile?: { full_name?: string | null } | null;
}

export interface Note {
  id: string;
  note_text: string;
  created_at: string;
  users_profile?: { full_name?: string | null } | null;
}

export interface TeamMember {
  id: string;
  full_name: string;
}


export interface SubService {
  sub_service_id: string;
  per_gst_registration?: boolean;
  period_type?: string | null;
  frequency?: string | null;
  sub_services?: { name?: string | null; services?: { name?: string | null } | null } | null;
}

export interface TaskTemplate {
  id: string;
  sub_service_id: string;
  title: string;
}

export interface Props {
  task: Task;
  activity: Activity[];
  /** Who did this service for the client in the latest earlier period. */
  previousPerson?: { name: string; period: string } | null;
  notes: Note[];
  team: TeamMember[];
  steps: import('@/components/tasks/task-steps-panel').Step[];
  cfDefs: import('@/lib/repositories/task-custom-fields').CustomFieldDefinition[];
  cfValues: import('@/lib/repositories/task-custom-fields').CustomFieldValue[];
  allLabels: import('@/lib/repositories/task-custom-fields').TaskLabel[];
  assignedLabels: string[];
  workdone: import('@/lib/repositories/work-done').WorkDoneRow[];
  subServices: SubService[];
  taskTemplates: TaskTemplate[];
  currentUserId: string;
  canEdit: boolean;
  canEditSteps: boolean;
  canDelete: boolean;
  /** True for firm admins. Admins may also correct completed tasks. */
  isAdmin: boolean;
  /** May change assignees and reviewers (tasks.assign or admin). */
  canAssign: boolean;
  /** May sign off or send back this task, which waits for a check. */
  canVerify: boolean;
  /** The client's GST filing frequency, used to resolve monthly or quarterly periods. */
  clientGstFrequency?: string | null;
  /** The client's GST registrations to choose between. Empty when there is only one. */
  registrations?: import('@/lib/services/gst-registrations').RegistrationChoice[];
  /** Open the panel with the edit form already showing. */
  startInEdit?: boolean;
  basePath: string;
  clientPath: string;
  isModal?: boolean;
  onRefresh?: () => void;
}
