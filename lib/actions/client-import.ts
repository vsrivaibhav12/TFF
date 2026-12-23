'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/require-role';
import { hasCapability, requireCapability } from '@/lib/auth/require-capability';
import { ok, fail, type ActionResult } from '@/lib/actions/result';
import { parseClientsBuffer, type ParsedClientRow } from '@/lib/services/client-import-service';
import { parseGstnPasteText } from '@/lib/services/gstn-paste-service';
import { validateImportFile } from '@/lib/validation/file-import';
import { listKnownClients } from '@/lib/repositories/client-import';
import { freeLabel, planClientImport, rowClientId, type KnownClient, type RowChoice } from '@/lib/services/client-import-plan';
import { checkSharedPan, clientWriteError, panOf } from '@/lib/services/client-service';
import { addRegistration } from '@/lib/services/gst-registration-service';

export interface ImportPreview {
  rows: ParsedClientRow[];
  summary: { total: number; ready: number; error: number };
  fileName: string;
  source?: 'file' | 'gstn_paste';
  /** Clients already using a PAN or GSTIN in the file. */
  known: KnownClient[];
}

export interface ImportErrorEntry {
  row_index: number;
  business_name: string;
  error: string;
}

/**
 * Parse the uploaded file (CSV or XLSX) on the server and return a preview.
 * No DB writes happen on preview — only validation.
 */
export async function previewClientImportAction(formData: FormData): Promise<ActionResult<ImportPreview>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'clients.create');
    const file = formData.get('file');
    if (!(file instanceof File)) return fail('No file provided', 'VALIDATION');

    const ab = await file.arrayBuffer();
    const validation = validateImportFile(file, ab);
    if (!validation.ok) return fail(validation.error, 'VALIDATION');

    const buf = Buffer.from(ab);
    const rows = parseClientsBuffer(buf, file.name);
    if (rows.length === 0) return fail('No data rows found in the file', 'EMPTY');

    const summary = {
      total: rows.length,
      error: rows.filter((r) => r.errors.length > 0).length,
      ready: rows.length - rows.filter((r) => r.errors.length > 0).length,
    };
    return ok({ rows, summary, fileName: file.name, source: 'file', known: await listKnownClients(rows) });
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}

/**
 * Preview a multiline-paste of GSTINs (no paid API; pure regex + state-code lookup).
 * Each line becomes a row pre-filled with GSTIN, derived PAN (positions 3-12), and
 * state name. Caller fills in business_name and contact details inline before commit.
 */
export async function previewGstnPasteAction(input: {
  text: string;
}): Promise<ActionResult<ImportPreview>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'clients.create');
    if (!input?.text || typeof input.text !== 'string') return fail('No GSTINs provided', 'VALIDATION');
    const rows = parseGstnPasteText(input.text);
    if (rows.length === 0) return fail('No GSTINs found in input', 'EMPTY');
    if (rows.length > 200) return fail('Maximum 200 GSTINs per paste — split into smaller batches', 'VALIDATION');

    // Flag each row that lacks a business_name (it's required to commit).
    for (const r of rows) {
      if (!r.business_name) r.errors.push('Business name required — fill in before importing');
    }
    const summary = {
      total: rows.length,
      error: rows.filter((r) => r.errors.length > 0).length,
      ready: rows.filter((r) => r.errors.length === 0).length,
    };
    return ok({ rows, summary, fileName: `GSTN paste (${rows.length} rows)`, source: 'gstn_paste', known: await listKnownClients(rows) });
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}

/**
 * Commit the import: insert valid rows into `clients` and write an audit
 * batch record to `client_import_batches`. A row whose PAN is already known follows
 * planClientImport: another GSTIN of that client, a separate business, or skipped.
 */
export async function commitClientImportAction(input: {
  file_name: string;
  rows: ParsedClientRow[];
  choices?: Record<number, RowChoice>;
}): Promise<ActionResult<{
  batch_id: string;
  inserted: number;
  gstins_added: number;
  skipped: number;
  failed: number;
  errors: ImportErrorEntry[];
}>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'clients.create');
    if (!Array.isArray(input.rows) || input.rows.length === 0) {
      return fail('No rows to import', 'VALIDATION');
    }
    const sb = createClient();
    const known = await listKnownClients(input.rows);
    const plan = planClientImport(input.rows, known, input.choices ?? {});
    // Clients made by this import, so a later row can add its GSTIN to one.
    const made = new Map<string, string>();
    const canEdit = await hasCapability(me, 'clients.edit');

    // --- Group auto-create / lookup ---
    const groupNames = Array.from(new Set(input.rows.map((r) => r.group).filter(Boolean) as string[]));
    const groupNameToId = new Map<string, string>();
    if (groupNames.length > 0) {
      const { data: existingGroups } = await sb
        .from('client_groups')
        .select('id, name')
        .in('name', groupNames)
        .eq('is_deleted', false);
      (existingGroups ?? []).forEach((g: any) => groupNameToId.set(g.name, g.id));

      const missingNames = groupNames.filter((n) => !groupNameToId.has(n));
      for (const name of missingNames) {
        const { data: newGroup, error: groupErr } = await sb
          .from('client_groups')
          .insert({ name })
          .select('id')
          .single();
        if (groupErr) {
          // Auto-create group failed; row will skip group assignment
        } else if (newGroup) {
          groupNameToId.set(name, newGroup.id);
        }
      }
    }

    let inserted = 0;
    let gstinsAdded = 0;
    let skipped = 0;
    let failed = 0;
    const errors: ImportErrorEntry[] = [];

    type ClientPayload = {
      business_name: string;
      pan: string | null;
      gstin: string | null;
      category: string | null;
      industry: string | null;
      primary_contact_person: string | null;
      primary_contact_email: string | null;
      primary_contact_phone: string | null;
      city: string | null;
      state: string | null;
      pincode: string | null;
      group_id: string | null;
    };

    function buildPayload(r: ParsedClientRow): ClientPayload {
      return {
        business_name: r.business_name,
        pan: panOf(r),
        gstin: r.gstin ?? null,
        category: r.category ?? null,
        industry: r.industry ?? null,
        primary_contact_person: r.primary_contact_person ?? null,
        primary_contact_email: r.primary_contact_email ?? null,
        primary_contact_phone: r.primary_contact_phone ?? null,
        city: r.city ?? null,
        state: r.state ?? null,
        pincode: r.pincode ?? null,
        group_id: r.group ? (groupNameToId.get(r.group) ?? null) : null,
      };
    }

    for (const r of input.rows) {
      if (r.errors.length > 0) {
        failed++;
        errors.push({
          row_index: r.row_index,
          business_name: r.business_name || '(no name)',
          error: r.errors.join('; '),
        });
        continue;
      }

      const step = plan.get(r.row_index);
      const problem = (error: string) => errors.push({ row_index: r.row_index, business_name: r.business_name, error });
      if (step?.kind === 'skip' || step?.kind === 'ask') {
        skipped++;
        problem(step.kind === 'ask' ? `${step.reason}. Choose what to do with this row` : step.reason);
        continue;
      }
      try {
        if (step?.kind === 'add_gstin') {
          if (!canEdit) throw new Error('You need permission to edit clients to add a GST registration');
          const clientId = made.get(step.clientId) ?? step.clientId;
          if (clientId.startsWith('row:')) throw new Error('The row this belongs to was not imported');
          const now = (await listKnownClients([{ ...r, pan: undefined }], clientId))[0];
          await addRegistration(clientId, r.gstin as string, now ? freeLabel(now, r.gstin as string) : null, me.id);
          gstinsAdded++;
          continue;
        }
        // Asked again here: the PAN may belong to a client this person cannot see, or one added since the preview.
        const shared = await checkSharedPan(panOf(r), null, step?.kind === 'create' && step.sharesPan);
        const { data, error } = await sb.from('clients').insert({ ...buildPayload(r), ...(shared && { shares_pan: true }) }).select('id').single();
        if (error) throw clientWriteError(error);
        made.set(rowClientId(r.row_index), data.id);
        inserted++;
      } catch (e: any) {
        failed++;
        problem(e?.message ?? 'Could not be imported');
      }
    }

    const { data: batch, error: batchErr } = await sb
      .from('client_import_batches')
      .insert({
        uploaded_by: me.id,
        source_filename: input.file_name,
        total_rows: input.rows.length,
        successful_rows: inserted + gstinsAdded,
        skipped_rows: skipped,
        error_rows: failed,
        errors,
        status: 'completed',
      })
      .select('id')
      .single();
    if (batchErr) return fail(`Batch audit failed: ${batchErr.message}`, 'DB');

    revalidatePath('/admin/clients');
    revalidatePath('/team/clients');
    revalidatePath('/admin/clients/import');
    return ok({ batch_id: batch.id, inserted, gstins_added: gstinsAdded, skipped, failed, errors });
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}
