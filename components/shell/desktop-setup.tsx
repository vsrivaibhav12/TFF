'use client';
import { useEffect, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { MonitorDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { sendTestNotificationAction } from '@/lib/actions/push';
import { installApp, isInstalledWindow, useCanInstall } from '@/lib/pwa/install';
import { desktopState, turnOffDesktopNotifications, turnOnDesktopNotifications, type DesktopState } from '@/lib/pwa/push-client';

const DISMISSED = 'tff-desktop-setup-dismissed';

/** One line at the top of the page that offers installing, then notifications, until each is done or put aside. */
export function DesktopSetupStrip({ userId }: { userId: string }) {
  const canInstall = useCanInstall();
  const [state, setState] = useState<DesktopState | null>(null);
  const [dismissed, setDismissed] = useState('');
  const [pending, start] = useTransition();

  useEffect(() => {
    setState(desktopState(userId));
    setDismissed(localStorage.getItem(DISMISSED) ?? '');
  }, [userId]);

  if (state === null) return null; // nothing on the server or before the browser has been asked
  const step = canInstall && !dismissed.includes('install') ? 'install' : state === 'off' && !dismissed.includes('notify') ? 'notify' : null;
  if (!step) return null;

  function putAside() {
    const next = `${dismissed} ${step}`.trim();
    localStorage.setItem(DISMISSED, next);
    setDismissed(next);
  }
  function go() {
    start(async () => {
      if (step === 'install') { await installApp(); return; }
      const error = await turnOnDesktopNotifications(userId);
      setState(desktopState(userId));
      if (error) toast.error(error); else toast.success('Desktop notifications are on');
    });
  }

  return (
    <div data-testid="desktop-setup" className="tff-card mb-5 hidden flex-wrap items-center gap-3 px-4 py-3 md:flex print:hidden">
      <MonitorDown className="h-4 w-4 shrink-0 text-teal-600" />
      <p className="min-w-0 flex-1 text-sm text-slate-700">
        {step === 'install'
          ? 'Install the portal on this computer to open it from the taskbar in its own window.'
          : 'Get a desktop notification when work is assigned to you or something needs your attention.'}
      </p>
      <Button size="sm" onClick={go} disabled={pending}>{step === 'install' ? 'Install' : 'Turn on'}</Button>
      <Button size="sm" variant="ghost" onClick={putAside} disabled={pending}>Not now</Button>
    </div>
  );
}

const NOTIFY_TEXT: Record<DesktopState, string> = {
  on: 'On for this computer. Signing out stops them until you sign in again.',
  off: 'Shown by Windows, even when the portal is closed, as long as your browser is running.',
  blocked: 'Blocked in the browser. Allow notifications for this site in its site settings, then reload this page.',
  unsupported: 'Not available in this browser.',
};

/** Only the browser may switch this on, so a website can do no more than say where. */
const STARTUP_STEPS = {
  edge: { address: 'edge://apps', steps: 'Find TFF Portal, choose Details, then turn on Auto-start on device login.' },
  chrome: { address: 'chrome://apps', steps: 'Right-click TFF Portal, then choose Start app when you sign in.' },
};

function StartWithWindows() {
  const [browser, setBrowser] = useState<keyof typeof STARTUP_STEPS | null>(null);
  useEffect(() => {
    const ua = navigator.userAgent;
    if (/Windows/.test(ua)) setBrowser(/Edg\//.test(ua) ? 'edge' : /Chrome\//.test(ua) ? 'chrome' : null);
  }, []);
  if (!browser) return null;
  const { address, steps } = STARTUP_STEPS[browser];

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      toast.success('Address copied. Paste it into the browser address bar.');
    } catch {
      toast.error(`Could not copy. Type ${address} in the address bar.`);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="start-with-windows">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-slate-900">Start with Windows</div>
        <p className="mt-1 text-xs text-slate-500">
          Install the portal first. Then open a browser tab at <span className="font-mono text-slate-700">{address}</span>. {steps} Notifications then arrive from the moment you sign in to Windows.
        </p>
      </div>
      <Button size="sm" variant="outline" onClick={copy}>Copy address</Button>
    </div>
  );
}

/** Install and notification settings for the computer the person is using. */
export function DesktopSettings({ userId }: { userId: string }) {
  const canInstall = useCanInstall();
  const [state, setState] = useState<DesktopState | null>(null);
  const [installed, setInstalled] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    setState(desktopState(userId));
    setInstalled(isInstalledWindow());
  }, [userId]);

  function toggle(on: boolean) {
    start(async () => {
      const error = on ? await turnOnDesktopNotifications(userId) : (await turnOffDesktopNotifications(userId), null);
      setState(desktopState(userId));
      if (error) toast.error(error);
    });
  }
  function test() {
    start(async () => {
      const r = await sendTestNotificationAction();
      if (r.success) toast.success('Test sent. It should appear in a few seconds.');
      else toast.error(r.error);
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-slate-900">Portal app</div>
          <p className="mt-1 text-xs text-slate-500">
            {installed
              ? 'You are using the installed app.'
              : canInstall
                ? 'Opens from the taskbar in its own window.'
                : 'To install it, open the browser menu in Chrome or Edge and choose Install. If it is already installed, open it from the Start menu.'}
          </p>
        </div>
        {canInstall && !installed && <Button size="sm" onClick={() => start(async () => { await installApp(); })} disabled={pending}>Install</Button>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <Label htmlFor="desktop-notifications">Desktop notifications</Label>
          <p className="mt-1 text-xs text-slate-500">{state ? NOTIFY_TEXT[state] : 'Checking this browser.'}</p>
        </div>
        {state === 'on' && <Button size="sm" variant="ghost" onClick={test} disabled={pending}>Send a test</Button>}
        <Switch id="desktop-notifications" data-testid="desktop-notifications" checked={state === 'on'} onCheckedChange={toggle} disabled={pending || (state !== 'on' && state !== 'off')} />
      </div>
      <StartWithWindows />
      <div data-testid="window-tips">
        <div className="text-sm font-medium text-slate-900">Working in the app</div>
        <p className="mt-1 text-xs text-slate-500">To give the portal the full window, choose Hide title bar, the small arrow beside the window buttons.</p>
        <p className="mt-1 text-xs text-slate-500">To import an Excel or CSV file, drop it anywhere on the portal, or right-click it in Windows and choose Open with, then TFF Portal.</p>
      </div>
    </div>
  );
}
