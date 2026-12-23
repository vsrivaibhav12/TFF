'use server';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import { ok, fail, type ActionResult } from '@/lib/actions/result';
import { importCredentials, importDsc, readCredentialsFile, readDscFile, type VaultImportResult } from '@/lib/services/vault-import-service';
import { previewCredentials, previewDsc, type VaultPreview } from '@/lib/services/vault-import';

// The file is sent again to save it, and read again here. So the preview never has to carry a password or PIN back to
// the browser, and nothing the browser says about a row is trusted.

const failed = (e: unknown) => {
  const err = e as { message?: string; code?: string } | null;
  return fail(err?.message ?? 'Could not read the file', err?.code ?? 'UNKNOWN');
};

export async function previewCredentialsImportAction(form: FormData): Promise<ActionResult<VaultPreview>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'credentials.manage');
    const { name, rows } = await readCredentialsFile(form.get('file'));
    return ok(previewCredentials(name, rows));
  } catch (e: unknown) {
    return failed(e);
  }
}

export async function commitCredentialsImportAction(form: FormData): Promise<ActionResult<VaultImportResult>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'credentials.manage');
    const { rows } = await readCredentialsFile(form.get('file'));
    const result = await importCredentials(rows, me.id, form.get('replace') === '1');
    revalidatePath('/admin/credentials');
    revalidatePath('/team/credentials');
    return ok(result);
  } catch (e: unknown) {
    return failed(e);
  }
}

export async function previewDscImportAction(form: FormData): Promise<ActionResult<VaultPreview>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'dsc.manage');
    const { name, rows } = await readDscFile(form.get('file'));
    return ok(previewDsc(name, rows));
  } catch (e: unknown) {
    return failed(e);
  }
}

export async function commitDscImportAction(form: FormData): Promise<ActionResult<VaultImportResult>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'dsc.manage');
    const { rows } = await readDscFile(form.get('file'));
    const result = await importDsc(rows, me.id);
    revalidatePath('/admin/dsc');
    revalidatePath('/team/dsc');
    return ok(result);
  } catch (e: unknown) {
    return failed(e);
  }
}
