import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';

// updateClient validates with this construction (lib/actions/clients.ts). If a zod release starts filling in
// fields that were not sent, saving one field would blank the client's others.
const optionalStr = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((val) => (val === undefined || val === null || val === '' ? '' : String(val)), z.union([z.literal(''), schema])).optional();

describe('Partial updates carry only the fields that were sent', () => {
  const update = z.object({ business_name: z.string().min(1), pan: optionalStr(z.string()), notes: optionalStr(z.string()) }).partial().extend({ id: z.guid() });
  const id = '11111111-2222-3333-4444-555555555555';

  it('a field that was not sent stays absent', () => {
    assert.deepEqual(update.parse({ id, notes: 'x' }), { id, notes: 'x' });
  });

  it('a field sent empty is still cleared', () => {
    assert.deepEqual(update.parse({ id, pan: null }), { id, pan: '' });
  });
});
