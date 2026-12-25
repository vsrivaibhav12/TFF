'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useRolePrefix } from '@/lib/hooks/use-role-prefix';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { ListColumn } from '@/lib/services/list-layout';
import { DataList } from '@/components/list/DataList';
import { Badge } from '@/components/ui/badge';
import { ChevronLeft, Upload, FileSpreadsheet, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { useOpenedFile } from '@/lib/pwa/opened-file';
import { formatDateIST } from '@/lib/utils';
import {
  previewTaskImportAction,
  commitTaskImportAction,
  type TaskImportPreview,
} from '@/lib/actions/task-import';

const ROWS = { one: 'row', many: 'rows' };
const COLUMNS: ListColumn[] = [
  { id: 'row', label: 'Row', kind: 'amount', width: 60 },
  { id: 'client', label: 'Client', kind: 'text', width: 170, fixed: true, grow: true },
  { id: 'status', label: 'Status', kind: 'text', width: 180, fixed: true, grow: true },
  { id: 'pan', label: 'PAN', kind: 'reference', width: 105 },
  { id: 'service', label: 'Sub-service', kind: 'text', width: 125 },
  { id: 'assignee', label: 'Assignee', kind: 'text', width: 120 },
  { id: 'priority', label: 'Priority', kind: 'text', width: 80 },
  { id: 'year', label: 'Year', kind: 'text', width: 60 },
  { id: 'period', label: 'Period', kind: 'text', width: 75 },
  { id: 'due', label: 'Due date', kind: 'text', width: 100, group: false },
];

export default function TaskImportForm() {
  const router = useRouter();
  const prefix = useRolePrefix();
  const [preview, setPreview] = useState<TaskImportPreview | null>(null);
  const [pending, startTransition] = useTransition();

  // A file opened from Windows or dropped on the portal goes straight to the preview.
  useOpenedFile('tasks', (file) => {
    const fd = new FormData();
    fd.set('file', file);
    runPreview(fd);
  });

  function onUploadPreview(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    runPreview(new FormData(e.currentTarget));
  }

  function runPreview(fd: FormData) {
    startTransition(async () => {
      const r = await previewTaskImportAction(fd);
      if (!r.success) { toast.error(r.error); return; }
      setPreview(r.data);
      toast.success(`Parsed ${r.data.summary.total} row${r.data.summary.total === 1 ? '' : 's'}`);
    });
  }

  function commit() {
    if (!preview) return;
    const ready = preview.rows.filter((r) => r.errors.length === 0);
    if (ready.length === 0) { toast.error('No valid rows to import'); return; }
    startTransition(async () => {
      const r = await commitTaskImportAction({
        file_name: preview.fileName,
        rows: preview.rows,
      });
      if (!r.success) { toast.error(r.error); return; }
      toast.success(
        `Imported ${(r as any).data.inserted} task${(r as any).data.inserted === 1 ? '' : 's'} · skipped ${(r as any).data.skipped} · failed ${(r as any).data.failed}`,
      );
      setPreview(null);
      router.push(`${prefix}/tasks`);
    });
  }

  return (
    <div className={`space-y-8 ${preview ? '' : 'max-w-5xl'}`}>
      <Link href={`${prefix}/tasks`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ChevronLeft className="h-4 w-4" /> Tasks
      </Link>

      <div>
        <h1 className="tff-page-title">Bulk import tasks</h1>
        <p className="tff-page-subtitle">
          Upload a CSV or Excel file to create tasks in bulk. We will automatically link clients to sub-services if missing, and attach the active task template.
        </p>
      </div>

      {!preview && (
        <div className="tff-card tff-card-pad space-y-4">
          <div className="flex items-start gap-3">
            <FileSpreadsheet className="h-5 w-5 text-teal-600 mt-0.5" />
            <div className="text-sm space-y-2">
              <p className="font-medium">Expected columns (any order, case-insensitive):</p>
              <code className="block rounded bg-slate-50 border border-slate-200 p-3 text-xs leading-relaxed">
                Client Name <span className="text-slate-500">(required)</span>, Client PAN, Sub Service Code/Name <span className="text-slate-500">(required)</span>,
                Assignee Name (several with a comma between them), Priority, Year, Period, Due Date
              </code>
              <p className="text-slate-500 text-xs">
                <strong>Priority</strong> must be one of: low, medium, high, urgent.
              </p>
              <p className="text-slate-500 text-xs">
                <strong>Period</strong> must fit the service. Monthly: Year plus a month number (for example 2026 and 10), or the key 2026-10.
                Quarterly: Year is the financial year start (2026 for FY 2026-27) plus Q1 to Q4 (Q1 is April to June), or a key such as FY2026-27-Q2.
                Yearly: Year is the financial year start, or a key such as FY2025-26. Services with no period must leave both blank.
              </p>
              <p className="text-slate-500 text-xs">
                <strong>Due Date</strong> is an Excel date, 2026-12-25, or day first such as 25-12-2026. If it is blank, the task is due 7 days from today.
              </p>
            </div>
          </div>
          <form onSubmit={onUploadPreview} className="flex items-center gap-3 pt-2">
            <Input type="file" name="file" accept=".csv,.xlsx,.xls" required className="max-w-md" />
            <Button type="submit" disabled={pending}>
              <Upload className="h-4 w-4 mr-1" /> Preview
            </Button>
          </form>
        </div>
      )}

      {/* Preview / commit */}
      {preview && (
        <div className="space-y-4">
          <div className="tff-card tff-card-pad">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <h3 className="font-semibold">{preview.fileName}</h3>
                <Badge variant="success" className="gap-1">
                  <CheckCircle2 className="h-3 w-3" /> {preview.summary.ready} ready
                </Badge>
                {preview.summary.error > 0 && (
                  <Badge variant="warning" className="gap-1">
                    <AlertTriangle className="h-3 w-3" /> {preview.summary.error} with errors
                  </Badge>
                )}
                <span className="text-sm text-slate-500">{preview.summary.total} total</span>
              </div>
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" onClick={() => setPreview(null)} disabled={pending}>
                  Cancel
                </Button>
                <Button onClick={commit} disabled={pending || preview.summary.ready === 0}>
                  {pending ? 'Importing…' : `Import ${preview.summary.ready} task${preview.summary.ready === 1 ? '' : 's'}`}
                </Button>
              </div>
            </div>
          </div>

          <DataList id="task-import-preview" label="Import preview" noun={ROWS} columns={COLUMNS} tall search="Search rows"
            rows={preview.rows.map((r: any) => ({
              id: String(r.row_index),
              values: { row: r.row_index, client: r.client_name || null, pan: r.client_pan || null, service: r.sub_service || null, assignee: r.assignee || null, priority: r.priority || null, year: r.period_year ? String(r.period_year) : null, period: r.period || null, due: r.due_date || null, status: r.errors.length > 0 ? 'To fix' : 'Ready' },
              cells: {
                due: <span>{/^\d{4}-\d{2}-\d{2}$/.test(r.due_date ?? '') && r.errors.length === 0 ? formatDateIST(r.due_date) : r.due_date || '—'}</span>,
                status: r.errors.length > 0 ? <span className="block whitespace-normal text-xs text-amber-700">{r.errors.join('; ')}</span> : <Badge variant="success" className="text-xs">Ready</Badge>,
              },
            }))} />
        </div>
      )}
    </div>
  );
}
