import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { DEFAULT_SETTINGS, readSettings, type FirmSettings } from '@/lib/services/firm-settings';

type Db = ReturnType<typeof createClient>;

/** The settings as they are now. A scheduled job passes its own client. If they cannot be read, today's defaults are used: a page never fails for them. */
export async function loadFirmSettings(sb: Db): Promise<FirmSettings> {
  const { data, error } = await sb.from('firm_settings').select('key, value').limit(50);
  if (error) { if (!['42P01', 'PGRST205'].includes(error.code)) console.error('[settings] not read, using the defaults', error.message); return DEFAULT_SETTINGS; }
  return readSettings(data ?? []);
}
/** For screens and actions, as the person signed in. */
export const getFirmSettings = async (): Promise<FirmSettings> => loadFirmSettings(createClient());

/** For changing them: here a failed read must stop, or the defaults would be written over what is there. */
export async function readFirmSettingsStrict(): Promise<FirmSettings | null> {
  const { data, error } = await createClient().from('firm_settings').select('key, value').limit(50);
  if (error) { if (['42P01', 'PGRST205'].includes(error.code)) return null; throw error; }
  return readSettings(data ?? []);
}
export async function saveFirmSetting(key: string, value: unknown, by: string): Promise<void> {
  const { data, error } = await createClient().from('firm_settings').upsert({ key, value, updated_by: by, updated_at: new Date().toISOString() }, { onConflict: 'key' }).select('key');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('settings: no row was saved');
}
