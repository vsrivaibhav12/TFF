'use server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/require-role';
import { ServiceError, type ActionResult } from '@/lib/actions/result';
import { guarded, parse, uuid } from '@/lib/actions/run';
import * as repo from '@/lib/repositories/rules';
import { writeAudit } from '@/lib/services/audit-service';
import { checkRule, noteStart, previewRule, ruleColumns, runRule, type RulePreview } from '@/lib/services/rule-service';
import { RULE_SOURCE, ruleSchema, type RuleColumn } from '@/lib/services/rules';

// Rules act on everybody's records, so only admins make them. They run each morning from
// /api/cron/rules, and here when an admin presses Run now: then with that admin's own access, never the service key.

const PATHS = ['/admin/rules'];
const source = z.string().regex(RULE_SOURCE, 'Choose what the rule is about');

export async function ruleColumnsAction(input: unknown): Promise<ActionResult<RuleColumn[]>> {
  await requireRole('admin');
  return guarded(async () => ruleColumns(parse(source, input)));
}

export async function previewRuleAction(input: unknown): Promise<ActionResult<RulePreview>> {
  await requireRole('admin');
  return guarded(async () => { const i = parse(z.object({ source, definition: ruleSchema }), input); return previewRule(i.source, i.definition); });
}

/** Turning a rule on, or changing one that is on, starts it afresh: what happened before that is left alone. */
const starting = (on: boolean) => ({ is_on: on, on_since: on ? new Date().toISOString() : null, has_baseline: false, last_problem: null });

export async function saveRuleAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const me = await requireRole('admin');
  return guarded(async () => {
    const i = parse(z.object({ id: uuid.nullable(), name: z.string().trim().min(1, 'Name the rule').max(80, 'Keep the name to 80 characters'), source, definition: ruleSchema, on: z.boolean() }), input);
    await checkRule(i.source, i.definition);
    const start = starting(i.on);
    const fields = { name: i.name, definition: i.definition, owner_id: me.id, ...start };
    let id = i.id;
    if (id) {
      const now = await repo.getRule(id);
      if (!now || now.is_archived) throw new ServiceError('This rule is no longer there', 'NOT_FOUND');
      if (now.source !== i.source) throw new ServiceError('What a rule is about cannot be changed. Make a new rule', 'VALIDATION');
      if (!(await repo.updateRule(id, fields))) throw new ServiceError('Not saved', 'NOT_ALLOWED');
    } else id = await repo.insertRule({ ...fields, source: i.source });
    if (start.on_since) await noteStart(id, i.source, i.definition, start.on_since);
    await writeAudit({ action: i.id ? 'rule.update' : 'rule.create', entity_type: 'rule', entity_id: id, performed_by: me.id, details: { name: i.name, source: i.source, definition: i.definition, on: i.on } });
    return { id };
  }, PATHS);
}

export async function setRuleAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const me = await requireRole('admin');
  return guarded(async () => {
    const { id, to } = parse(z.object({ id: uuid, to: z.enum(['off', 'removed']) }), input);
    const rule = await repo.getRule(id);
    if (!rule || rule.is_archived) throw new ServiceError('This rule is no longer there', 'NOT_FOUND');
    if (!(await repo.updateRule(id, { ...starting(false), ...(to === 'removed' ? { is_archived: true } : {}) }))) throw new ServiceError('Not saved', 'NOT_ALLOWED');
    await writeAudit({ action: `rule.${to}`, entity_type: 'rule', entity_id: id, performed_by: me.id, details: { name: rule.name } });
    return { id };
  }, PATHS);
}

export async function runRuleAction(input: unknown): Promise<ActionResult<{ done: number; skipped: number; failed: number; note: string }>> {
  const me = await requireRole('admin');
  return guarded(async () => {
    const id = parse(uuid, input);
    const rule = await repo.getRule(id);
    if (!rule || rule.is_archived) throw new ServiceError('This rule is no longer there', 'NOT_FOUND');
    if (!rule.is_on) throw new ServiceError('Turn the rule on first', 'NOT_ALLOWED');
    const r = await runRule(id, me.id);
    if (r.rules === 0) throw new ServiceError('The rule is running already. Try again in a few minutes', 'CONFLICT');
    await writeAudit({ action: 'rule.run', entity_type: 'rule', entity_id: id, performed_by: me.id, details: { name: rule.name, done: r.done, skipped: r.skipped, failed: r.failed } });
    return r;
  }, PATHS);
}

export async function ruleHistoryAction(input: unknown): Promise<ActionResult<Awaited<ReturnType<typeof repo.ruleHistory>>>> {
  await requireRole('admin');
  return guarded(async () => repo.ruleHistory(parse(uuid, input)));
}
