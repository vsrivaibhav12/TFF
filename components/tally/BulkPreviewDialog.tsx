'use client';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export interface BulkRow { key: string; before: string; after: string }

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  beforeHead: string;
  afterHead: string;
  confirmLabel: string;
  rows: BulkRow[];
  pending: boolean;
  onConfirm: () => void;
}

/** Shows every change before it happens. Nothing changes until the reviewer confirms. */
export function BulkPreviewDialog({ open, onOpenChange, title, description, beforeHead, afterHead, confirmLabel, rows, pending, onConfirm }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[50vh] overflow-auto rounded-xl border border-slate-200">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
              <tr><th className="px-3 py-2 font-medium">{beforeHead}</th><th className="px-3 py-2 font-medium">{afterHead}</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-t border-slate-100">
                  <td className="px-3 py-2 text-slate-500">{r.before}</td>
                  <td className="px-3 py-2 text-slate-900">{r.after}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>Cancel</Button>
          <Button onClick={onConfirm} disabled={pending || rows.length === 0}>{pending ? 'Working' : confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
