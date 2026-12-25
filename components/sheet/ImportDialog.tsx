'use client';

import type * as React from 'react';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { readSheetFileAction } from '@/lib/actions/sheets';
import { guessColumns, planFile, type ImportRules } from '@/lib/services/sheet/import';
import type { SheetRecord } from '@/lib/services/sheet/rows';
import type { CellValue, SheetColumn } from '@/lib/services/sheet/cells';
import type { Preview } from '@/components/sheet/PreviewDialog';

/** Bring in a file people already keep: choose it, say which column is which, then check the preview. */
export function ImportDialog<R extends SheetRecord>({ rows, columns, valueOf, rules, about, extra, onPlan, onClose, onClosed }: {
  rules: ImportRules; /** How lines find their row, for the person. */ about: string; /** Something this sheet can do with the lines first, such as adding rows. */ extra?: (lines: string[][], mapping: string[]) => React.ReactNode; rows: R[]; columns: SheetColumn[]; valueOf: (row: R, columnId: string) => CellValue; onPlan: (p: Preview) => void; onClose: () => void; onClosed: () => void;
}) {
  const [file, setFile] = useState<{ name: string; headings: string[]; lines: string[][] } | null>(null);
  const [mapping, setMapping] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const choices = columns.filter((c) => (!c.locked && !c.single && c.kind !== 'action') || c.id === rules.key || c.id === rules.also);

  const read = (f: File | undefined) => {
    if (!f) return;
    start(async () => {
      const form = new FormData();
      form.set('file', f);
      const r = await readSheetFileAction(form).catch(() => null);
      if (!r?.success) { setFile(null); setError(r?.error ?? 'Could not read the file. Try again'); return; }
      setError(null);
      setFile({ name: f.name, ...r.data });
      setMapping(guessColumns(r.data.headings, choices, rules));
    });
  };
  const key = mapping.includes(rules.key);
  const something = mapping.some((m) => m && m !== rules.key && m !== rules.also);
  const next = () => {
    if (!file) return;
    const p = planFile({ lines: file.lines, mapping, rows, columns, valueOf, rules });
    onPlan({ title: `Bring in ${file.name}`, cells: p.cells, same: p.same, skipped: p.skipped });
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent onCloseAutoFocus={onClosed} className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>Bring in an Excel file</DialogTitle><DialogDescription>{about} Nothing is saved until you have seen the changes.</DialogDescription></DialogHeader>
        <div className="space-y-4">
          <input type="file" accept=".xlsx,.xls,.csv" aria-label="Excel or CSV file" disabled={pending} onChange={(e) => read(e.target.files?.[0])} className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-300 file:bg-white file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-slate-900" />
          {pending && <p role="status" className="text-sm text-slate-500">Reading the file…</p>}
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          {file && (
            <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
              <p className="text-sm text-slate-500">{file.lines.length} {file.lines.length === 1 ? 'line' : 'lines'}. Say which column of the sheet each one goes into.</p>
              {file.headings.map((h, i) => (
                <label key={`${i}-${h}`} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate text-slate-900">{h || `Column ${i + 1}`}<span className="block truncate text-xs text-slate-500">{file.lines.find((l) => l[i]?.trim())?.[i] ?? 'Blank'}</span></span>
                  <select value={mapping[i] ?? ''} onChange={(e) => setMapping((m) => file.headings.map((_, j) => (j === i ? e.target.value : m[j] === e.target.value ? '' : m[j] ?? '')))} className="h-9 w-52 shrink-0 rounded-lg border border-slate-300 bg-white px-2 text-sm">
                    <option value="">Leave out</option>
                    {choices.map((c) => <option key={c.id} value={c.id}>{c.id === rules.key || c.id === rules.also ? `${c.label} (to find the ${rules.rowName})` : c.label}</option>)}
                  </select>
                </label>
              ))}
              {extra?.(file.lines, mapping)}
              {!key && <p className="text-sm text-amber-700">Choose the column that holds the {rules.keyName}.</p>}
            </div>
          )}
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={next} disabled={!file || pending || !key || !something}>See the changes</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
