import type { ActionResult } from '@/lib/actions/result';

type Confirm = (o: { title: string; description: string; confirmText?: string; cancelText?: string }) => Promise<boolean>;

/** Save a client; when its PAN belongs to another client, ask whether this is a different business and save again. Null when the person goes back. */
export async function saveAskingAboutPan<T>(save: (separateBusiness: boolean) => Promise<ActionResult<T>>, confirm: Confirm): Promise<ActionResult<T> | null> {
  const first = await save(false);
  if (first.success || first.code !== 'PAN_SHARED') return first;
  const yes = await confirm({
    title: 'Is this a separate business?',
    description: `${first.error}. Save this as a separate client only if it is a different business. Income tax is filed once for a PAN, so link it to one of them. If it is the same business with another GST registration, go back and add the GSTIN on that client's page.`,
    confirmText: 'Yes, separate business',
    cancelText: 'Go back',
  });
  return yes ? save(true) : null;
}
