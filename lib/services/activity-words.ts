// Turns stored history records ("status_changed", "tally.regroup_client") into plain words. Pure.
export type ActivityTone = 'good' | 'warn' | 'bad' | 'info' | 'accent' | 'mute';
export type ActivityWords = { text: string; tone: ActivityTone };

const STATUS: Record<string, [string, ActivityTone]> = {
  pending: ['Moved back to pending', 'mute'], in_progress: ['Started', 'accent'], blocked: ['Waiting on the client', 'warn'],
  completed: ['Completed', 'good'], cancelled: ['Cancelled', 'mute'],
};
const FIELD: Record<string, string> = {
  due_date: 'due date', assigned_to: 'owner', reviewer_id: 'reviewer', priority: 'priority', period_key: 'period', title: 'title',
  description: 'description', sub_service_id: 'service', is_billable: 'billing', bill_reference: 'bill reference', bill_amount: 'bill amount', arn_reference: 'ARN',
};
const plain = (s: string) => s.replace(/[._]+/g, ' ').trim();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function describeTaskActivity(a: { action: string; field_name?: string | null; old_value?: string | null; new_value?: string | null }): ActivityWords {
  switch (a.action) {
    case 'created': return { text: 'Task created', tone: 'accent' };
    case 'status_changed': {
      if (a.old_value === 'completed' && a.new_value !== 'completed') return { text: 'Reopened', tone: 'warn' };
      const [text, tone] = STATUS[a.new_value ?? ''] ?? [`Status changed to ${plain(a.new_value ?? 'unknown')}`, 'mute'];
      return { text, tone };
    }
    case 'note_added': return { text: 'Added a note', tone: 'mute' };
    case 'task_stuck': return { text: 'Marked stuck', tone: 'info' };
    case 'task_unstuck': return { text: 'No longer stuck', tone: 'accent' };
    case 'blocked_on_client': return { text: 'Waiting on the client', tone: 'warn' };
    case 'unblocked_from_client': return { text: 'The client has responded', tone: 'accent' };
    case 'task_verified': return { text: a.new_value === 'rejected' ? 'Sent back at checking' : 'Checked and verified', tone: a.new_value === 'rejected' ? 'warn' : 'good' };
    case 'reopened': case 'task_reopened': return { text: 'Reopened', tone: 'warn' };
  }
  const fields = (a.field_name ?? '').split(',').map((f) => f.trim()).filter(Boolean).map((f) => FIELD[f] ?? plain(f.replace(/_id$/, '')));
  if (fields.length > 0 && /updat|chang|edit|assign/i.test(a.action)) return { text: `Changed the ${fields.join(', ')}`, tone: 'mute' };
  return { text: cap(plain(a.action)), tone: 'mute' };
}

const CLIENT: Record<string, ActivityWords> = {
  'client.create': { text: 'Client added', tone: 'accent' },
  'client.update': { text: 'Client details updated', tone: 'mute' },
  'client.delete': { text: 'Client removed', tone: 'bad' },
  'client.assign_team': { text: 'Team member assigned', tone: 'accent' },
  'client.unassign_team': { text: 'Team member unassigned', tone: 'mute' },
  'tally.link': { text: 'Linked to a Tally ledger', tone: 'accent' },
  'tally.unlink': { text: 'Unlinked from the Tally ledger', tone: 'warn' },
  'tally.rename_client': { text: 'Name updated to match Tally', tone: 'mute' },
  'tally.regroup_client': { text: 'Group updated to match Tally', tone: 'mute' },
  'tally.create_client': { text: 'Client added from Tally', tone: 'accent' },
  'tally.archive_client': { text: 'Archived: not in Tally', tone: 'warn' },
  'tally.set_not_billed_reason': { text: 'Noted why this client is not billed', tone: 'mute' },
};

export function describeClientChange(action: string): ActivityWords {
  return CLIENT[action] ?? { text: cap(plain(action.replace(/^(client|tally)\./, ''))), tone: 'mute' };
}
