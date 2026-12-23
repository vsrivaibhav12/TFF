'use client';
import { useEffect, useRef } from 'react';
import { cannotOpen, type ImportTarget } from '@/lib/services/open-file';

// Carries a file opened from Windows, or dropped on the portal, to the import screen. It stays in this window's memory
// only: nothing is uploaded until the import screen reads it.
let waiting: { target: ImportTarget; file: File } | null = null;
const listeners = new Set<() => void>();

export function sendToImport(target: ImportTarget, file: File): void {
  waiting = { target, file };
  listeners.forEach((l) => l());
}

/** Calls `use` with a file meant for this import screen, whether it came before the screen opened or while it was open. */
export function useOpenedFile(target: ImportTarget, use: (file: File) => void): void {
  const latest = useRef(use);
  useEffect(() => { latest.current = use; });
  useEffect(() => {
    const take = () => {
      if (waiting?.target !== target) return;
      const { file } = waiting;
      waiting = null;
      latest.current(file);
    };
    take();
    listeners.add(take);
    return () => { listeners.delete(take); };
  }, [target]);
}

/** Reads the file into memory now, so saving or closing it in Excel afterwards cannot break the import. */
export async function readFile(f: File): Promise<{ file: File } | { error: string }> {
  const problem = cannotOpen(f);
  if (problem) return { error: problem };
  try {
    return { file: new File([await f.arrayBuffer()], f.name, { type: f.type }) };
  } catch {
    return { error: 'Could not read this file. Close it in Excel and try again' };
  }
}
