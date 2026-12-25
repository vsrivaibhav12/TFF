'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Pill } from '@/components/ui/pill';
import { RuleDialog } from '@/components/rules/RuleDialog';
import { ruleHistoryAction, runRuleAction, setRuleAction } from '@/lib/actions/rules';
import type { RuleHit, RuleRun, SavedRule } from '@/lib/repositories/rules';
import type { Option } from '@/lib/services/sheet/library';
import { formatDateIST, formatTimeIST } from '@/lib/utils';

const at = (iso: string) => `${formatDateIST(iso)}, ${formatTimeIST(iso)}`;
const OUTCOME: Record<string, string> = { done: 'Done', skipped: 'Nothing done', failed: 'Failed', started: 'Not finished' };

export function RuleCard({ rule, sentence, about, sources, staff }: { rule: SavedRule; sentence: string; about: string; sources: Option[]; staff: Option[] }) {
  const router = useRouter();
  const [busy, start] = React.useTransition();
  const [removing, setRemoving] = React.useState(false);
  const [history, setHistory] = React.useState<{ hits: RuleHit[]; runs: RuleRun[] } | null>(null);
  const to = (state: 'off' | 'removed') => start(async () => {
    const r = await setRuleAction({ id: rule.id, to: state }).catch(() => null);
    if (!r?.success) { toast.error(r?.error ?? 'Could not change the rule. Try again'); return; }
    toast.success(state === 'off' ? 'The rule is off' : 'Rule removed');
    router.refresh();
  });
  const run = () => start(async () => {
    const r = await runRuleAction(rule.id).catch(() => null);
    if (!r?.success) { toast.error(r?.error ?? 'Could not run it. Try again'); return; }
    const { done, skipped, failed, note } = r.data;
    const text = done + skipped + failed === 0 ? note || 'Nothing to act on right now' : `Acted on ${done}${skipped ? `, nothing to do for ${skipped}` : ''}${failed ? `, ${failed} failed` : ''}${note ? `. ${note}` : ''}`;
    if (failed || note) toast.warning(text); else toast.success(text);
    router.refresh();
  });
  const show = () => start(async () => {
    const r = await ruleHistoryAction(rule.id).catch(() => null);
    if (r?.success) setHistory(r.data); else toast.error(r?.error ?? 'Could not read the history. Try again');
  });
  return (
    <li className="tff-card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0"><h2 className="font-medium text-slate-900">{rule.name}</h2><p className="text-xs text-slate-500">{about}</p></div>
        <Pill tone={rule.is_on ? 'good' : 'mute'} icon={false}>{!rule.is_on ? 'Off' : rule.definition.when?.kind === 'manual' ? 'When you run it' : 'On'}</Pill>
      </div>
      <p className="text-sm text-slate-700">{sentence}</p>
      {rule.last_problem && <p className="text-sm text-amber-700">{rule.last_problem}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {rule.is_on && <Button size="sm" variant="teal" disabled={busy} onClick={run}>{busy ? 'Working…' : 'Run now'}</Button>}
        <RuleDialog rule={rule} sources={sources} staff={staff}><Button size="sm" variant="outline" disabled={busy}>{rule.is_on ? 'Change' : 'Change or turn on'}</Button></RuleDialog>
        {rule.is_on && <Button size="sm" variant="outline" disabled={busy} onClick={() => to('off')}>Turn off</Button>}
        <Button size="sm" variant="ghost" disabled={busy} onClick={show}>What it did</Button>
        <Button size="sm" variant="ghost" className="text-red-600" disabled={busy} onClick={() => setRemoving(true)}>Remove</Button>
        <span className="ml-auto text-xs text-slate-500">{rule.last_run_at ? `Last run ${at(rule.last_run_at)}` : 'Not run yet'}</span>
      </div>
      <ConfirmDialog open={removing} onOpenChange={setRemoving} title={`Remove ${rule.name}?`} description="It stops at once. What it has already done stays as it is." confirmText="Remove" isDestructive onConfirm={() => to('removed')} />
      <Dialog open={!!history} onOpenChange={(o) => { if (!o) setHistory(null); }}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader><DialogTitle>What {rule.name} did</DialogTitle><DialogDescription>The latest 200 records and 30 runs.</DialogDescription></DialogHeader>
          {history && (history.hits.length === 0 ? <p className="text-sm text-slate-500">It has not acted on anything yet.</p> : <ul className="divide-y divide-slate-100 text-sm">{history.hits.map((h) => <li key={h.id} className="py-2"><p className="text-slate-900">{h.record_label}</p><p className="text-xs text-slate-500">{at(h.acted_at)} · {OUTCOME[h.outcome] ?? h.outcome}{h.details ? ` · ${h.details}` : ''}</p></li>)}</ul>)}
          {history && history.runs.length > 0 && <section><h3 className="mb-1 text-sm font-medium">Runs</h3><ul className="text-xs text-slate-500">{history.runs.map((r) => <li key={r.id} className="py-0.5">{at(r.ran_at)}: looked at {r.looked}, done {r.done}, nothing to do {r.skipped}, failed {r.failed}{r.note ? `. ${r.note}` : ''}</li>)}</ul></section>}
        </DialogContent>
      </Dialog>
    </li>
  );
}
