'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ClipboardList, FileSpreadsheet, KeyRound, Lock, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { importTargetsAction } from '@/lib/actions/open-file';
import { readFile, sendToImport } from '@/lib/pwa/opened-file';
import { importPath, TARGET_LABELS, type ImportTarget } from '@/lib/services/open-file';

type Role = 'admin' | 'team';
const ICON = { clients: Users, tasks: ClipboardList, credentials: Lock, dsc: KeyRound };

function TargetButtons({ role, targets, file, onDone }: { role: Role; targets: ImportTarget[]; file: File; onDone?: () => void }) {
  const router = useRouter();
  if (targets.length === 0) return <p className="text-sm text-slate-600">You do not have permission to import. Ask an admin.</p>;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {targets.map((t) => {
        const Icon = ICON[t];
        return (
          <button
            key={t}
            type="button"
            onClick={() => { sendToImport(t, file); onDone?.(); router.push(importPath(role, t)); }}
            className="rounded-xl border border-[#E8EAEE] bg-white p-4 text-left transition-colors hover:border-teal-600 hover:bg-[#F5FBFA]"
            data-testid={`open-as-${t}`}
          >
            <Icon className="h-5 w-5 text-teal-600" />
            <div className="mt-2 text-sm font-semibold text-slate-900">{TARGET_LABELS[t].title}</div>
            <p className="mt-0.5 text-xs text-slate-500">{TARGET_LABELS[t].body}</p>
          </button>
        );
      })}
    </div>
  );
}

const NEXT = 'You will see every row before anything is saved.';

interface LaunchQueue { setConsumer(use: (p: { files?: Array<{ getFile(): Promise<File> }> }) => void): void }

/** Where Windows sends a spreadsheet opened with the portal. */
export function OpenFilePage({ role, targets }: { role: Role; targets: ImportTarget[] }) {
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function take(f: File) {
    const r = await readFile(f);
    setFile('file' in r ? r.file : null);
    setProblem('error' in r ? r.error : null);
  }

  useEffect(() => {
    (window as unknown as { launchQueue?: LaunchQueue }).launchQueue?.setConsumer((p) => {
      const handle = p.files?.[0];
      if (!handle) return;
      if (p.files!.length > 1) toast.message('One file opens at a time. This is the first one.');
      handle.getFile().then(take, () => setProblem('Could not read this file. Close it in Excel and try again'));
    });
  }, []);

  return (
    <div className="mx-auto max-w-xl space-y-6 pt-6">
      <div>
        <h1 className="tff-page-title">Open a spreadsheet</h1>
        <p className="tff-page-subtitle">{file ? `What does this file hold? ${NEXT}` : 'Choose an Excel or CSV file to import.'}</p>
      </div>
      <div className="tff-card tff-card-pad space-y-4">
        {file ? (
          <>
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-teal-600" /><span className="truncate">{file.name}</span>
            </div>
            <TargetButtons role={role} targets={targets} file={file} />
          </>
        ) : (
          <Input type="file" accept=".csv,.xlsx,.xls" aria-label="Spreadsheet" onChange={(e) => { const f = e.target.files?.[0]; if (f) void take(f); }} />
        )}
        {problem && <p className="text-sm text-red-600" role="alert">{problem}</p>}
      </div>
    </div>
  );
}

/**
 * Drop a spreadsheet anywhere on the portal to import it. Without this the browser leaves the page to show the dropped
 * file, losing whatever was being typed. Places that take files themselves are left alone.
 */
export function FileDrop() {
  const [over, setOver] = useState(false);
  const [dropped, setDropped] = useState<{ file: File; role: Role; targets: ImportTarget[] } | null>(null);

  useEffect(() => {
    const ours = (e: DragEvent) =>
      !e.defaultPrevented && !!e.dataTransfer?.types.includes('Files') && !(e.target instanceof HTMLInputElement && e.target.type === 'file');
    const onOver = (e: DragEvent) => {
      if (!ours(e)) { setOver(false); return; }
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'copy';
      setOver(true);
    };
    const onLeave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const onDrop = async (e: DragEvent) => {
      setOver(false);
      if (!ours(e)) return;
      e.preventDefault();
      const f = e.dataTransfer!.files[0];
      if (!f) return;
      const [r, who] = await Promise.all([readFile(f), importTargetsAction().catch(() => null)]);
      if ('error' in r) { toast.error(r.error); return; }
      if (!who?.success) { toast.error('Could not reach the server. Try again'); return; }
      setDropped({ file: r.file, ...who.data });
    };
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  return (
    <>
      {over && (
        <div className="pointer-events-none fixed inset-3 z-[160] flex items-center justify-center rounded-2xl border-2 border-dashed border-teal-600 bg-white/85" data-testid="drop-hint">
          <div className="flex items-center gap-2 text-sm font-semibold text-teal-800"><FileSpreadsheet className="h-5 w-5" />Drop an Excel or CSV file to import it</div>
        </div>
      )}
      <Dialog open={!!dropped} onOpenChange={(o) => { if (!o) setDropped(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="break-words pr-6">Import {dropped?.file.name}</DialogTitle>
            <DialogDescription>What does this file hold? {NEXT}</DialogDescription>
          </DialogHeader>
          {dropped && <TargetButtons {...dropped} onDone={() => setDropped(null)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
