'use client';
import { useSyncExternalStore } from 'react';

// Chrome and Edge offer installation once, through an event that can come before any component is on screen.
// It is kept here until somebody presses Install.
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let offer: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    offer = e as InstallPromptEvent;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    changed();
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};

export const useCanInstall = (): boolean => useSyncExternalStore(subscribe, () => offer !== null, () => false);

/** Shows the browser's own install window. */
export async function installApp(): Promise<boolean> {
  if (!offer) return false;
  const e = offer;
  offer = null; // it can be used only once
  await e.prompt();
  const { outcome } = await e.userChoice;
  changed();
  return outcome === 'accepted';
}

/** True when this window is the installed app rather than a browser tab. */
export const isInstalledWindow = (): boolean => window.matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)').matches;
