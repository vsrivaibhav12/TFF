'use client';
import { useSyncExternalStore } from 'react';

// A small window that stays above other programs (Chrome and Edge, on computers). It belongs to the portal window that
// opened it and closes with it; the timer itself carries on.
interface DocumentPictureInPicture { requestWindow(o: { width: number; height: number }): Promise<Window> }

let win: Window | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

const api = () => (window as unknown as { documentPictureInPicture?: DocumentPictureInPicture }).documentPictureInPicture;

export const useFloatingWindow = (): Window | null => useSyncExternalStore(subscribe, () => win, () => null);
export const useCanFloat = (): boolean => useSyncExternalStore(subscribe, () => !!api(), () => false);

export async function openFloatingWindow(): Promise<void> {
  if (win) { win.focus(); return; }
  const w = await api()!.requestWindow({ width: 320, height: 172 });
  // The new window starts without any styles, so it gets the portal's.
  document.head.querySelectorAll('link[rel="stylesheet"], style').forEach((n) => w.document.head.appendChild(n.cloneNode(true)));
  w.document.documentElement.className = document.documentElement.className;
  w.document.documentElement.lang = 'en';
  w.document.body.className = document.body.className;
  w.document.title = 'Work timer';
  w.addEventListener('pagehide', () => { win = null; changed(); });
  win = w;
  changed();
}

export const closeFloatingWindow = (): void => win?.close();
