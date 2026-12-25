import { z } from 'zod';

export const clientCategoryEnum = z.enum([
  'sole_proprietor', 'partnership', 'llp', 'pvt_ltd', 'public_ltd', 'huf', 'aop', 'ngo', 'other',
]);
export const taskStatusEnum = z.enum(['pending', 'in_progress', 'completed', 'cancelled']);
export type TaskStatus = z.infer<typeof taskStatusEnum>;

// v3 stuck-reason taxonomy.
export const stuckReasonEnum = z.enum([
  'client_clarification', 'gst_portal_down', 'itd_portal_down', 'mcadown',
  'mismatch_investigation', 'awaiting_third_party', 'awaiting_management',
  'dsc_issue', 'payment_pending', 'other',
]);

export const createTaskSchema = z.object({
  client_id: z.guid(),
  sub_service_id: z.guid().optional().nullable(),
  gst_registration_id: z.guid().optional().nullable(),
  task_template_id: z.guid().optional().nullable(),
  title: z.string().min(2).max(200),
  description: z.string().max(2000).optional().nullable(),
  assigned_to: z.guid().optional().nullable(),
  /** Everyone on the task, the main person first. */
  assignee_ids: z.array(z.guid()).max(20).optional(),
  reviewer_id: z.guid().optional().nullable(),
  due_date: z.string().date(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  period_year: z.number().int().min(2000).max(2100).optional().nullable(),
  period_month: z.number().int().min(1).max(12).optional().nullable(),
  period_quarter: z.number().int().min(1).max(4).optional().nullable(),
  period_key: z.string().max(20).optional().nullable(),
  is_billable: z.boolean().default(false),
  bill_reference: z.string().max(80).optional().nullable(),
  bill_amount: z.number().nonnegative().optional().nullable(),
});
export type CreateTaskInput = z.infer<typeof createTaskSchema>;

export const updateTaskBillingSchema = z.object({
  task_id: z.guid(),
  is_billable: z.boolean(),
  bill_reference: z.string().max(80).optional().nullable(),
  bill_amount: z.number().nonnegative().optional().nullable(),
});

export const updateTaskArnSchema = z.object({
  task_id: z.guid(),
  arn_reference: z.string().max(120).optional().nullable(),
  is_arn_client_visible: z.boolean().optional(),
});

export const reopenTaskSchema = z.object({
  task_id: z.guid(),
  reason: z.string().min(1).max(500),
});

export const transitionTaskSchema = z.object({
  task_id: z.guid(),
  to_status: taskStatusEnum,
  note: z.string().max(2000).optional(),
  arn_reference: z.string().max(120).optional().nullable(),
  is_arn_client_visible: z.boolean().optional(),
  bill_reference: z.string().max(80).optional().nullable(),
  bill_amount: z.number().nonnegative().optional().nullable(),
});
