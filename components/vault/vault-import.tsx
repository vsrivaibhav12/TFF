'use client';
import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ChevronLeft, Download, ShieldCheck, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Pill } from '@/components/ui/pill';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { commitCredentialsImportAction, commitDscImportAction, previewCredentialsImportAction, previewDscImportAction } from '@/lib/actions/vault-import';
import { csvEscapeCell } from '@/lib/csv-utils';
import { useRolePrefix } from '@/lib/hooks/use-role-prefix';
import { useOpenedFile } from '@/lib/pwa/opened-file';
import { SAMPLES, type PreviewRow, type VaultPreview } from '@/lib/services/vault-import';
import { formatDateIST } from '@/lib/utils';

type Kind = 'credentials' | 'dsc';

const ABOUT = {
  credentials: {
    title: 'Import portal logins', back: 'Credentials', one: 'login', many: 'logins',
    subtitle: 'Add many logins from Excel or CSV. Passwords are encrypted before they are saved.',
    preview: previewCredentialsImportAction, commit: commitCredentialsImportAction,
    columns: ['Client name or PAN (PAN is safer), Portal, User name, Password. Portal URL, Security question and Security answer are optional.',
      'Or one row for each client with the portals side by side: "GST user id", "GST password", "Income tax user id", "Income tax password" and so on.'],
  },
  dsc: {
    title: 'Import digital signatures', back: 'DSC', one: 'certificate', many: 'certificates',
    subtitle: 'Add many digital signature certificates from Excel or CSV. PINs and passwords are encrypted before they are saved.',
    preview: previewDscImportAction, commit: commitDscImportAction,
    columns: ['Client name or PAN (PAN is safer), Holder name and Expiry date.',
      'Optional: Holder email, Holder phone, Class, Type, Serial number, Issuer, Issued date, Status, Custodian, Location, Registered portals, PIN, Password. Class 3 and eToken are used when those are blank. Dates are day first, such as 25-12-2026.'],
  },
} as const;

const STATUS: Record<PreviewRow['status'], { tone: 'good' | 'warn' | 'bad'; label: string }> = {
  ready: { tone: 'good', label: 'Ready' }, duplicate: { tone: 'warn', label: 'In the vault' }, error: { tone: 'bad', label: 'Fix' },
};
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export function VaultImport({ kind }: { kind: Kind }) {
  const about = ABOUT[kind];
  const router = useRouter();
  const list = `${useRolePrefix()}/${kind}`;
  const [preview, setPreview] = useState<VaultPreview | null>(null);
  const [replace, setReplace] = useState(false);
  const [pending, start] = useTransition();
  // The file stays in this window and is sent again to save, so passwords never come back from the server.
  const file = useRef<File | null>(null);

  function read(f: File) {
    file.current = f;
    setReplace(false);
    const form = new FormData();
    form.set('file', f);
    start(async () => {
      const r = await about.preview(form).catch(() => null);
      if (r?.success) setPreview(r.data);
      else toast.error(r?.error ?? 'Could not read the file. Try again');
    });
  }
  useOpenedFile(kind, read);

  function save() {
    if (!file.current) return;
    const form = new FormData();
    form.set('file', file.current);
    if (replace) form.set('replace', '1');
    start(async () => {
      const r = await about.commit(form).catch(() => null);
      if (!r?.success) { toast.error(r?.error ?? 'Could not save. Check the list before trying again'); return; }
      const { added, updated, skipped, failed } = r.data;
      const text = [`${added} added`, updated && `${updated} updated`, skipped && `${skipped} already in the vault`, failed && `${failed} not saved`].filter(Boolean).join(', ');
      if (failed) toast.warning(text); else toast.success(text);
      router.push(list);
    });
  }

  function sample() {
    const csv = SAMPLES[kind].map((r) => r.map(csvEscapeCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: `${kind}-sample.csv` }).click();
    URL.revokeObjectURL(url);
  }

  const toSave = preview ? preview.ready + (replace ? preview.duplicates : 0) : 0;
  // Rows that need attention first.
  const order = { error: 0, duplicate: 1, ready: 2 };
  const rows = preview ? [...preview.rows].sort((a, b) => order[a.status] - order[b.status] || a.row - b.row) : [];

  return (
    <div className="max-w-5xl space-y-6">
      <Link href={list} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ChevronLeft className="h-4 w-4" /> {about.back}</Link>
      <div>
        <h1 className="tff-page-title">{about.title}</h1>
        <p className="tff-page-subtitle">{about.subtitle}</p>
      </div>

      {!preview ? (
        <div className="tff-card tff-card-pad space-y-4">
          <div className="space-y-2 text-sm text-slate-600">
            <p className="font-medium text-slate-900">Columns, in any order</p>
            {about.columns.map((c) => <p key={c}>{c}</p>)}
            <p>Only the first sheet is read. You will see every row before anything is saved.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Input type="file" accept=".csv,.xlsx,.xls" aria-label="Spreadsheet" className="max-w-md" disabled={pending} onChange={(e) => { const f = e.target.files?.[0]; if (f) read(f); }} data-testid="vault-import-file" />
            <Button type="button" variant="outline" onClick={sample}><Download className="h-4 w-4" /> Sample file</Button>
            {pending && <span className="text-sm text-slate-500" role="status">Reading the file…</span>}
          </div>
        </div>
      ) : (
        <>
          <div className="tff-card tff-card-pad space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="mr-1 text-sm font-semibold text-slate-900">{preview.fileName}</h2>
                <Pill tone="good" icon={false}>{preview.ready} ready</Pill>
                {preview.duplicates > 0 && <Pill tone="warn" icon={false}>{preview.duplicates} already in the vault</Pill>}
                {preview.errors > 0 && <Pill tone="bad" icon={false}>{preview.errors} to fix</Pill>}
              </div>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setPreview(null)} disabled={pending}>Choose another file</Button>
                <Button onClick={save} disabled={pending || toSave === 0} data-testid="vault-import-save"><Upload className="h-4 w-4" /> {pending ? 'Saving…' : `Import ${toSave} ${toSave === 1 ? about.one : about.many}`}</Button>
              </div>
            </div>
            {kind === 'credentials' && preview.duplicates > 0 && (
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <Checkbox checked={replace} onCheckedChange={(v) => setReplace(v === true)} className="mt-0.5" />
                <span>Replace the passwords of the {preview.duplicates} already in the vault with the ones in this file. The old passwords are not kept.</span>
              </label>
            )}
            {preview.errors > 0 && <p className="text-sm text-slate-600">Rows to fix are left out. Correct them in the file and import it again: rows already saved are recognised and skipped.</p>}
            <p className="flex items-start gap-2 text-sm text-slate-600"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" /> The spreadsheet itself is not encrypted. Delete it once the import is done.</p>
          </div>

          <div className="tff-card max-h-[560px] overflow-auto">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-white">
                <TableRow>
                  <TableHead>Row</TableHead><TableHead>Client</TableHead>
                  {preview.columns.map((c) => <TableHead key={c}>{c}</TableHead>)}
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r, i) => (
                  <TableRow key={`${r.row}-${i}`}>
                    <TableCell className="align-top tabular-nums text-slate-500">{r.row}</TableCell>
                    <TableCell className="align-top font-medium">{r.client || '—'}</TableCell>
                    {r.cells.map((c, j) => <TableCell key={preview.columns[j]} className="align-top">{isDate(c) ? formatDateIST(c) : c || <span className="text-slate-400">—</span>}</TableCell>)}
                    <TableCell className="align-top">
                      <Pill tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Pill>
                      {r.status !== 'duplicate' && r.problems.map((p) => <span key={p} className="mt-1 block text-xs text-slate-600">{p}</span>)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
