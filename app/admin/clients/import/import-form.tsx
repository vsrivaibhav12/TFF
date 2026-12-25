'use client';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ChevronLeft, Upload, FileSpreadsheet, AlertTriangle, CheckCircle2, ClipboardList } from 'lucide-react';
import { toast } from 'sonner';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { planClientImport, type RowChoice, type RowPlan } from '@/lib/services/client-import-plan';
import type { ListColumn } from '@/lib/services/list-layout';
import { DataList, type ListRow } from '@/components/list/DataList';
import { useOpenedFile } from '@/lib/pwa/opened-file';
import {
  previewClientImportAction,
  previewGstnPasteAction,
  commitClientImportAction,
  type ImportPreview,
} from '@/lib/actions/client-import';

type Mode = 'file' | 'paste';
type PreviewItem = ListRow & { row: any };

const ROWS = { one: 'row', many: 'rows' };
const FILE_COLUMNS: ListColumn[] = [
  { id: 'row', label: 'Row', kind: 'amount', width: 50 },
  { id: 'name', label: 'Business name', kind: 'text', width: 165, fixed: true, grow: true, group: false },
  { id: 'status', label: 'Status', kind: 'text', width: 200, fixed: true, grow: true },
  { id: 'pan', label: 'PAN', kind: 'reference', width: 110 },
  { id: 'gstin', label: 'GSTIN', kind: 'reference', width: 145 },
  { id: 'state', label: 'State', kind: 'text', width: 90 },
  { id: 'email', label: 'Email', kind: 'reference', width: 135 },
  { id: 'phone', label: 'Phone', kind: 'reference', width: 100 },
  { id: 'group', label: 'Group', kind: 'text', width: 95 },
];
const TYPED = new Set(['name', 'email', 'phone', 'status']);
const PASTE_COLUMNS: ListColumn[] = FILE_COLUMNS.map((c) => (TYPED.has(c.id) ? { ...c, width: Math.max(c.width, 155), plain: true } : c));
const rowDomId = (id: string) => `import-row-${id}`;
const outcome = (p: RowPlan | undefined) => (p?.kind === 'ask' ? 'To decide' : p?.kind === 'add_gstin' ? 'Adds a GSTIN' : p?.kind === 'skip' ? 'Skipped' : 'Ready');

export default function ClientImportPage() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('file');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [pending, startTransition] = useTransition();
  const [choices, setChoices] = useState<Record<number, RowChoice>>({});
  // Worked out again as names are typed and choices made; saving works it out once more against the database.
  const plan = useMemo(() => (preview ? planClientImport(preview.rows, preview.known, choices) : new Map<number, RowPlan>()), [preview, choices]);
  const count = (kind: RowPlan['kind']) => [...plan.values()].filter((p) => p.kind === kind).length;
  const willImport = count('create') + count('add_gstin');

  const items = useMemo(() => (preview?.rows ?? []).map((r: any): PreviewItem => ({
    id: String(r.row_index), row: r,
    values: { row: r.row_index, name: r.business_name || null, pan: r.pan ?? null, gstin: r.gstin ?? null, state: r.state ?? null, email: r.primary_contact_email ?? null, phone: r.primary_contact_phone ?? null, group: r.group ?? null, status: r.errors.length > 0 ? 'To fix' : outcome(plan.get(r.row_index)) },
  })), [preview, plan]);

  // A file opened from Windows or dropped on the portal goes straight to the preview.
  useOpenedFile('clients', (file) => {
    const fd = new FormData();
    fd.set('file', file);
    setMode('file');
    runPreview(fd);
  });

  function onUploadPreview(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    runPreview(new FormData(e.currentTarget));
  }

  function runPreview(fd: FormData) {
    startTransition(async () => {
      const r = await previewClientImportAction(fd);
      if (!r.success) { toast.error(r.error); return; }
      setPreview(r.data);
      setChoices({});
      toast.success(`Parsed ${r.data.summary.total} row${r.data.summary.total === 1 ? '' : 's'}`);
    });
  }

  function onPastePreview(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    startTransition(async () => {
      const r = await previewGstnPasteAction({ text: pasteText });
      if (!r.success) { toast.error(r.error); return; }
      setPreview(r.data);
      setChoices({});
      toast.success(`Parsed ${r.data.summary.total} GSTIN${r.data.summary.total === 1 ? '' : 's'}`);
    });
  }

  /** Inline edit for the paste-preview rows. */
  function patchRow(rowIndex: number, patch: Record<string, string>) {
    if (!preview) return;
    const next = { ...preview, rows: preview.rows.map((r) => {
      if (r.row_index !== rowIndex) return r;
      const updated: any = { ...r, ...patch };
      // Re-validate inline-editable fields:
      const errs = (r.errors ?? []).filter((e) =>
        !e.startsWith('Business name required') &&
        !e.startsWith('invalid email')
      );
      if (!updated.business_name) errs.push('Business name required — fill in before importing');
      if (updated.primary_contact_email && !/^\S+@\S+\.\S+$/.test(updated.primary_contact_email)) {
        errs.push(`invalid email: ${updated.primary_contact_email}`);
      }
      updated.errors = errs;
      return updated;
    }) };
    const summary = {
      total: next.rows.length,
      error: next.rows.filter((r) => r.errors.length > 0).length,
      ready: next.rows.filter((r) => r.errors.length === 0).length,
    };
    setPreview({ ...next, summary });
  }

  function commit() {
    if (!preview) return;
    if (willImport === 0) { toast.error('No rows to import'); return; }
    startTransition(async () => {
      const r = await commitClientImportAction({
        file_name: preview.fileName,
        rows: preview.rows,
        choices,
      });
      if (!r.success) { toast.error(r.error); return; }
      toast.success(
        `${r.data.inserted} added${r.data.gstins_added > 0 ? ` · ${r.data.gstins_added} more GST registrations` : ''} · ${r.data.skipped} skipped · ${r.data.failed} failed`,
      );
      setPreview(null);
      setPasteText('');
      router.push('/admin/clients');
    });
  }

  const isPasteMode = preview?.source === 'gstn_paste' || mode === 'paste';

  return (
    <div className={`space-y-8 ${preview ? '' : 'max-w-5xl'}`}>
      <Link href="/admin/clients" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ChevronLeft className="h-4 w-4" /> Clients
      </Link>

      <div>
        <h1 className="tff-page-title">Bulk import clients</h1>
        <p className="tff-page-subtitle">
          Two ways to add clients in bulk: upload a CSV / Excel file, or paste a list
          of GSTINs and we&apos;ll derive state and PAN automatically.
        </p>
      </div>

      {/* Mode switcher */}
      {!preview && (
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-sm">
          <button
            type="button"
            onClick={() => setMode('file')}
            className={`px-3 py-1.5 rounded-md flex items-center gap-2 ${mode === 'file' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'}`}
            data-testid="import-mode-file"
          >
            <FileSpreadsheet className="h-4 w-4" /> Upload file
          </button>
          <button
            type="button"
            onClick={() => setMode('paste')}
            className={`px-3 py-1.5 rounded-md flex items-center gap-2 ${mode === 'paste' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'}`}
            data-testid="import-mode-paste"
          >
            <ClipboardList className="h-4 w-4" /> Paste GSTINs
          </button>
        </div>
      )}

      {/* File-upload form */}
      {!preview && mode === 'file' && (
        <div className="tff-card tff-card-pad space-y-4">
          <div className="flex items-start gap-3">
            <FileSpreadsheet className="h-5 w-5 text-teal-600 mt-0.5" />
            <div className="text-sm space-y-2">
              <p className="font-medium">Expected columns (any order, case-insensitive):</p>
              <code className="block rounded bg-slate-50 border border-slate-200 p-3 text-xs leading-relaxed">
                business_name <span className="text-slate-500">(required)</span>, pan, gstin, category,
                industry, primary_contact_person, primary_contact_email,
                primary_contact_phone, city, state, pincode, group
              </code>
              <p className="text-slate-500 text-xs">
                <strong>category</strong> must be one of: sole_proprietor, partnership, llp,
                pvt_ltd, public_ltd, huf, aop, ngo, other.
              </p>
            </div>
          </div>
          <form onSubmit={onUploadPreview} className="flex items-center gap-3 pt-2">
            <Input type="file" name="file" accept=".csv,.xlsx,.xls" required className="max-w-md" data-testid="import-file-input" />
            <Button type="submit" disabled={pending} data-testid="import-preview-btn">
              <Upload className="h-4 w-4 mr-1" /> Preview
            </Button>
          </form>
        </div>
      )}

      {/* GSTN paste form */}
      {!preview && mode === 'paste' && (
        <div className="tff-card tff-card-pad space-y-4">
          <div className="flex items-start gap-3">
            <ClipboardList className="h-5 w-5 text-teal-600 mt-0.5" />
            <div className="text-sm space-y-2">
              <p className="font-medium">Paste one GSTIN per line.</p>
              <p className="text-slate-500 text-xs leading-relaxed">
                We&apos;ll validate the 15-char format, derive PAN from positions 3–12,
                and look up the state from the first 2 digits. You fill in business
                name and contact details in the preview table before importing.
                Maximum 200 GSTINs per paste.
              </p>
              <code className="block rounded bg-slate-50 border border-slate-200 p-2 text-xs leading-relaxed text-slate-500">
                33ABCDE1234F1Z5<br />
                27FGHIJ5678K2Z9<br />
                07LMNOP9012Q3Z4
              </code>
            </div>
          </div>
          <form onSubmit={onPastePreview} className="space-y-3 pt-2">
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Paste GSTINs here, one per line…"
              rows={8}
              required
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-500"
              data-testid="gstn-paste-input"
            />
            <Button type="submit" disabled={pending || !pasteText.trim()} data-testid="gstn-paste-preview-btn">
              <Upload className="h-4 w-4 mr-1" /> Preview
            </Button>
          </form>
        </div>
      )}

      {/* Preview / commit */}
      {preview && (
        <div className="space-y-4" data-testid="import-preview">
          <div className="tff-card tff-card-pad">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <h3 className="font-semibold">{preview.fileName}</h3>
                <Badge variant="success" className="gap-1">
                  <CheckCircle2 className="h-3 w-3" /> {willImport} ready
                </Badge>
                {count('ask') > 0 && <Badge variant="warning" className="gap-1"><AlertTriangle className="h-3 w-3" /> {count('ask')} to decide</Badge>}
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
                <Button onClick={commit} disabled={pending || willImport === 0} data-testid="import-commit-btn">
                  {pending ? 'Importing…' : `Import ${willImport} row${willImport === 1 ? '' : 's'}`}
                </Button>
              </div>
            </div>
            {count('ask') > 0 && <p className="text-xs text-slate-500 mt-3">Some rows have the PAN of another client. Say for each whether it is another GST registration of that client or a separate business. Rows left undecided are skipped.</p>}
            {isPasteMode && (
              <p className="text-xs text-slate-500 mt-3">
                Tip: fill in <strong>Business name</strong> for each row — it&apos;s required.
                Email and phone are optional. State and PAN were auto-derived from the GSTIN.
              </p>
            )}
          </div>

          {/* While names are being typed the rows stay put: those columns do not sort or filter. */}
          <DataList<PreviewItem> id={isPasteMode ? 'client-import-paste' : 'client-import-preview'} label="Import preview" noun={ROWS} columns={isPasteMode ? PASTE_COLUMNS : FILE_COLUMNS} rows={items} tall rowDomId={rowDomId}
            cell={({ row: r }, id) => {
              const field = (key: 'business_name' | 'primary_contact_email' | 'primary_contact_phone', placeholder: string) => (
                <Input value={r[key] ?? ''} onChange={(e) => patchRow(r.row_index, { [key]: e.target.value })} placeholder={placeholder} aria-label={`${placeholder}, row ${r.row_index}`} className="h-8 text-sm" />
              );
              if (isPasteMode && id === 'name') return field('business_name', 'Business name');
              if (isPasteMode && id === 'email') return field('primary_contact_email', 'Email (optional)');
              if (isPasteMode && id === 'phone') return field('primary_contact_phone', 'Phone (optional)');
              if (id === 'name' && r.business_name) return <span className="block whitespace-normal font-medium text-slate-900">{r.business_name}</span>;
              if (id !== 'status') return undefined;
              return r.errors.length > 0
                ? <span className="block whitespace-normal text-xs text-amber-700">{r.errors.join('; ')}</span>
                : <RowOutcome plan={plan.get(r.row_index)} choice={choices[r.row_index]} onChoose={(c) => setChoices((p) => ({ ...p, [r.row_index]: c }))} />;
            }} />
        </div>
      )}
    </div>
  );
}

/** What will happen to a row, with the question when its PAN belongs to a client of another name. */
function RowOutcome({ plan, choice, onChoose }: { plan: RowPlan | undefined; choice: RowChoice | undefined; onChoose: (c: RowChoice) => void }) {
  // The options are kept once a choice is made, so it can be changed.
  const [asked, setAsked] = useState<Extract<RowPlan, { kind: 'ask' }> | null>(null);
  const ask = plan?.kind === 'ask' ? plan : choice ? asked : null;
  if (plan?.kind === 'ask' && plan.reason !== asked?.reason) setAsked(plan);
  if (ask) {
    return (
      <div className="w-56 space-y-1">
        <p className="text-xs text-amber-700">{ask.reason}</p>
        <Select value={choice ?? ''} onValueChange={onChoose}>
          <SelectTrigger className="h-8 text-xs" aria-label="What to do with this row"><SelectValue placeholder="Decide" /></SelectTrigger>
          <SelectContent>
            {ask.options.map((o) => <SelectItem key={o.id} value={o.id}>Add this GSTIN to {o.name}</SelectItem>)}
            <SelectItem value="separate">Separate business, new client</SelectItem>
            <SelectItem value="skip">Skip</SelectItem>
          </SelectContent>
        </Select>
      </div>
    );
  }
  if (plan?.kind === 'add_gstin') return <span className="text-xs text-slate-600">Adds this GSTIN to {plan.clientName}</span>;
  if (plan?.kind === 'skip') return <span className="text-xs text-slate-500">Skipped. {plan.reason}</span>;
  return <Badge variant="success" className="text-xs">ready</Badge>;
}
