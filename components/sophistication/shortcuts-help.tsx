'use client';
import { popupOpen } from '@/lib/popup-open';
import { useEffect, useState } from 'react';
import { Keyboard } from 'lucide-react';
import { useRouter, usePathname } from 'next/navigation';

const SHORTCUTS = [
  ['⌘/Ctrl + K', 'Open command palette'],
  ['?', 'Show this overlay'],
  ['esc', 'Close overlays / palettes'],
  ['G then D', 'Go to dashboard'],
  ['G then C', 'Go to clients'],
  ['G then T', 'Go to tasks'],
  ['G then I', 'Go to inbox'],
  ['N', 'New (context-sensitive)'],
  ['J / ↓', 'Move down in lists'],
  ['K / ↑', 'Move up in lists'],
  ['⌘/Ctrl + ↵', 'Submit form'],
];

function triggerNewAction(pathname: string) {
  // Try to find and click a "New" button by common data-testid patterns
  const selectors = [
    '[data-testid="new-task-button"]',
    '[data-testid="notice-new"]',
    '[data-testid="cred-new"]',
    '[data-testid="dsc-new"]',
    'button[data-testid^="new-"]',
  ];
  for (const sel of selectors) {
    const btn = document.querySelector<HTMLButtonElement>(sel);
    if (btn) { btn.click(); return true; }
  }
  // Fallback: navigate to known "new" routes
  if (pathname.includes('/tasks') && !pathname.includes('/bulk-create')) {
    window.location.href = pathname.startsWith('/admin') ? '/admin/tasks/bulk-create' : pathname.replace(/\/tasks.*$/, '/tasks');
    return true;
  }
  if (pathname.includes('/clients')) {
    window.location.href = pathname.replace(/\/clients.*$/, '/clients');
    return true;
  }
  return false;
}

export default function ShortcutsHelp({
  role,
  open,
  onClose,
}: {
  role: 'admin' | 'team';
  open: boolean;
  onClose: () => void;
}) {
  const [g, setG] = useState(false);
  const router = useRouter();
  const pathname = usePathname();

  const basePath = role === 'admin' ? '/admin' : '/team';

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target && (e.target as HTMLElement).matches?.('input, textarea, [contenteditable]')) return;
      if (e.ctrlKey || e.metaKey || e.altKey || popupOpen()) return;
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        triggerNewAction(pathname ?? window.location.pathname);
      }
      else if (e.key === 'g' || e.key === 'G') setG(true);
      else if (g) {
        if (e.key === 'c') router.push(`${basePath}/clients`);
        else if (e.key === 't') router.push(`${basePath}/tasks`);
        else if (e.key === 'i') router.push(`${basePath}/inbox`);
        else if (e.key === 'd') router.push(basePath);
        setG(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [g, basePath, role, router, pathname]);

  if (!open) return null;
  return (
    <div
      role="button"
      tabIndex={-1}
      aria-label="Close keyboard shortcuts"
      className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } }}
      data-testid="shortcuts-overlay"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="max-w-md w-[90%] rounded-2xl border border-slate-200/50 bg-white/90 backdrop-blur-2xl shadow-2xl p-6"
      >
        <h3 className="text-base font-semibold flex items-center gap-2 tracking-tight">
          <Keyboard className="h-4 w-4 text-teal-600" />
          Keyboard shortcuts
        </h3>
        <div className="mt-4 divide-y divide-slate-100">
          {SHORTCUTS.map(([k, label]) => (
            <div key={k} className="flex items-center justify-between py-2.5 text-sm">
              <span className="text-slate-700">{label}</span>
              <kbd className="font-mono text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded border border-slate-200">
                {k}
              </kbd>
            </div>
          ))}
        </div>
        <div className="mt-4 text-xs text-slate-500">
          Press <kbd className="font-mono bg-slate-100 px-1 py-0.5 rounded text-xs">?</kbd> anytime to toggle this overlay.
        </div>
      </div>
    </div>
  );
}
