import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ServiceError } from '@/lib/actions/result';
import { planPaste } from '@/lib/services/sheet/clipboard';
import { lockOf } from '@/lib/services/sheet/rows';
import { newColumnItem, newStage, type TrackerColumn } from '@/lib/services/tracker-rules';
import { askBeforeSigning, readTrackerId, stageColumnId, trackerColumns, trackerRows, valueColumnId } from '@/lib/services/tracker-sheet';
import { makeTrackerSheetService, type TrackerSheetDeps } from '@/lib/services/tracker-sheet-service';
import type { TrackerRow } from '@/lib/services/tracker-view';

const S1 = '11111111-1111-4111-8111-111111111111', S2 = '11111111-1111-4111-8111-111111111112', TURN = '22222222-2222-4222-8222-222222222221', FILE = '22222222-2222-4222-8222-222222222222';
const col = (id: string, name: string, kind: TrackerColumn['kind'], scope: TrackerColumn['scope'] = 'job'): TrackerColumn => ({ id, name, kind, scope, options: [], task_field: null, is_archived: false });
const COLS = new Map([[TURN, col(TURN, 'Client', 'amount', 'client_year')], [FILE, col(FILE, 'Papers', 'file')]]);
const ITEMS = [newStage(S1, 'Prepared'), newStage(S2, 'Filed'), newColumnItem(TURN), newColumnItem(FILE)];
const CAN = { fill: true, sign: true };
const job = (over: Partial<TrackerRow> = {}): TrackerRow => ({
  taskId: 't1', clientId: 'c1', client: 'Example Traders', pan: 'AAAAA0000A', gstin: '', registrationId: null, registration: '', ownerId: null, owner: '', due: null, target: null, note: '', done: false, late: false, waiting: false, mine: false,
  billable: false, billReference: '', billAmount: null, next: [S1], stages: { [S1]: { state: 'ready', missing: [] }, [S2]: { state: 'waiting', why: 'After Prepared' } },
  cells: { [TURN]: { value: '500', shown: '500', state: 'open', why: '' }, [FILE]: { value: '', shown: '', state: 'open', why: '' } }, ...over,
});

describe('a tracker as a sheet', () => {
  const columns = trackerColumns(ITEMS, COLS, [], CAN);
  const at = (id: string) => columns.find((c) => c.id === id)!;
  it('keeps every column name its own', () => assert.equal(new Set(columns.map((c) => c.label.toLowerCase())).size, columns.length));
  it('offers a stage only when it can be signed', () => {
    const [r] = trackerRows([job()], ITEMS, COLS, CAN, false);
    assert.deepEqual([r.values[stageColumnId(S1)], lockOf(r, at(stageColumnId(S1)))], ['Sign off', null]);
    assert.equal(lockOf(r, at(stageColumnId(S2))), 'After Prepared');
    const [reader] = trackerRows([job()], ITEMS, COLS, { fill: false, sign: false }, false);
    assert.equal(reader.values[stageColumnId(S1)], 'Not signed'); assert.ok(lockOf(reader, at(stageColumnId(S1)))); assert.ok(lockOf(reader, at(valueColumnId(FILE))));
  });
  it('leaves a finished job alone, but its file still opens', () => {
    const [r] = trackerRows([job({ done: true, cells: { ...job().cells, [FILE]: { value: 't1/x/a.pdf', shown: 'a.pdf', state: 'open', why: '' } } })], ITEMS, COLS, CAN, false);
    assert.match(lockOf(r, at(valueColumnId(TURN)))!, /Only an admin/); assert.ok(lockOf(r, at('note')));
    assert.equal(lockOf(r, at(valueColumnId(FILE))), null);
  });
  it('never signs a stage by pasting', () => {
    const rows = trackerRows([job()], ITEMS, COLS, CAN, true);
    const p = planPaste({ block: [['x']], box: { top: 0, left: 0, bottom: 0, right: 0 }, rows, columns: [at(stageColumnId(S1))], valueOf: () => null });
    assert.equal(p.cells.length, 1);
    assert.ok(p.cells.every((c) => c.error));
  });
  it('asks only when there is something to ask', () => {
    const stage = newStage(S1, 'Prepared');
    assert.equal(askBeforeSigning(stage, job()), null);
    assert.deepEqual(askBeforeSigning(stage, job({ stages: { [S1]: { state: 'ready', missing: [TURN] } } })), { missing: [TURN], bill: false });
    assert.deepEqual(askBeforeSigning({ ...stage, then: { ...stage.then, askFee: true } }, job({ billable: true })), { missing: [], bill: true });
  });
  it('reads its own column ids only', () => { assert.equal(readTrackerId('col:x'), null); assert.deepEqual(readTrackerId(stageColumnId(S1)), { type: 'stage', id: S1 }); });
});

describe('saving a tracker sheet', () => {
  const make = (over: Partial<TrackerSheetDeps> = {}) => {
    const shared: Record<string, string> = { [TURN]: '500' };
    const log: string[] = [];
    const svc = makeTrackerSheetService({
      read: async () => { await new Promise((r) => setTimeout(r, 1)); return { target: null, note: null, values: { ...shared }, columns: [...COLS.values()] }; }, clientsOf: async (ids) => new Map(ids.map((i) => [i, 'c1'])),
      setValue: async (_t, c, v) => { shared[c] = v; log.push(v); }, setDetail: async (_t, f, v) => { log.push(`${f} ${v}`); }, ...over,
    });
    return { svc, log };
  };
  const me = { id: 'me', isAdmin: false };
  it('two different values for one shared value: the first is saved and the second is reported', async () => {
    const { svc, log } = make();
    const e = (value: number) => [{ columnId: valueColumnId(TURN), seen: 500, value }];
    const r = await svc.saveRows(me, [{ id: 't1', edits: e(600) }, { id: 't2', edits: e(700) }, { id: 't3', edits: e(600) }]);
    assert.deepEqual(r.map((x) => x.clashed.length), [0, 1, 0]);
    assert.ok(!log.includes('700'));
  });
  it('passes on what the tracker refuses, and takes no file or stage as text', async () => {
    const { svc, log } = make({ setValue: async () => { throw new ServiceError('For Asha'); } });
    const [r] = await svc.saveRows(me, [{ id: 't1', edits: [{ columnId: valueColumnId(TURN), seen: 500, value: 1 }, { columnId: valueColumnId(FILE), seen: null, value: 'other/a.pdf' }, { columnId: stageColumnId(S1), seen: null, value: 'x' }, { columnId: 'target', seen: null, value: '2026-12-31' }] }]);
    assert.deepEqual(r.problems.map((p) => p.columnId).sort(), [valueColumnId(TURN), valueColumnId(FILE), stageColumnId(S1)].sort());
    assert.deepEqual(log, ['target_date 2026-12-31']);
  });
});
