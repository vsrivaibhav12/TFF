import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildRegisterRows, linesToAdd, mayEdit, registerColumns, registerImport, registerSchema, type Register, type RegisterColumn, type RegisterRow } from '../lib/services/registers';
import { makeRegisterService } from '../lib/services/register-service';
import { checkOwnColumn, makeValueOf } from '../lib/services/sheet/own-formula';
import { planFile } from '../lib/services/sheet/import';

const REG: Register = { id: '10000000-0000-4000-8000-000000000001', name: 'Notices', note: '', icon: 'mail', row_label: 'Notice number', belongs_to: 'client', access: 'people', everyone_edits: false, is_archived: false };
const DUE = '20000000-0000-4000-8000-000000000001';
const PAID = '20000000-0000-4000-8000-000000000002';
const LEFT = '20000000-0000-4000-8000-000000000003';
const WHO = '20000000-0000-4000-8000-000000000004';
const COLS: RegisterColumn[] = [
  { id: DUE, name: 'Demand', kind: 'amount', options: [], formula: null, is_archived: false }, { id: PAID, name: 'Paid', kind: 'amount', options: [], formula: null, is_archived: false },
  { id: LEFT, name: 'Left', kind: 'amount', options: [], formula: `[#${DUE}] - [#${PAID}]`, is_archived: false }, { id: WHO, name: 'With', kind: 'person', options: [], formula: null, is_archived: false },
];
const ROW: RegisterRow = { id: '30000000-0000-4000-8000-000000000001', title: 'N-1', client: 'Asha Traders', task: null, created_at: '2026-12-01T20:00:00Z', values: [{ column_id: DUE, value: '500' }, { column_id: PAID, value: '200' }] };
const ADMIN = { id: 'a', role: 'admin' };
const TEAM = { id: 't', role: 'team' };

describe('who may change a register', () => {
  it('follows how it is shared', () => {
    assert.equal(mayEdit(ADMIN, { ...REG, access: 'admins' }, []), true);
    assert.equal(mayEdit(TEAM, { ...REG, access: 'admins' }, [{ user_id: 't', can_edit: true }]), false);
    assert.equal(mayEdit(TEAM, REG, [{ user_id: 't', can_edit: false }]), false);
    assert.equal(mayEdit(TEAM, REG, [{ user_id: 't', can_edit: true }]), true);
    assert.equal(mayEdit(TEAM, { ...REG, access: 'everyone' }, []), false);
    assert.equal(mayEdit(TEAM, { ...REG, access: 'everyone', everyone_edits: true }, []), true);
    assert.equal(mayEdit(ADMIN, { ...REG, is_archived: true }, []), false);
  });
  it('asks for somebody when it is for chosen people', () => assert.equal(registerSchema.safeParse({ ...REG, id: null, people: [] }).success, false));
});

describe('a register as a sheet', () => {
  it('shows its rows with calculated columns, and the Indian date it was added', () => {
    const [r] = buildRegisterRows([ROW], COLS);
    const valueOf = makeValueOf(COLS, '2026-12-25');
    assert.equal(valueOf(r, LEFT), 300);
    assert.equal(r.values.client, 'Asha Traders');
    assert.equal(r.values.added, '2026-12-02');
  });
  it('locks everything for somebody who may only look', () => assert.ok(registerColumns(REG, COLS, [], false).every((c) => c.locked)));
  it('refuses a column with a name the sheet has, and a formula on itself', () => {
    const all = registerColumns(REG, COLS, [], true);
    assert.throws(() => checkOwnColumn(null, 'client', null, COLS, all), /already has/);
    assert.throws(() => checkOwnColumn(null, 'New', '[Nothing] + 1', COLS, all));
    assert.equal(checkOwnColumn(null, 'New', '[Demand] * 2', COLS, all), `[#${DUE}] * 2`);
  });
});

describe('bringing in a file', () => {
  const rows = buildRegisterRows([ROW], COLS);
  const clients = [{ value: 'c1', label: 'Asha Traders' }, { value: 'c2', label: 'Ravi Mills' }, { value: 'c3', label: 'Same Name' }, { value: 'c4', label: 'same  name' }];
  const lines = [['N-1', 'asha traders', '900'], ['N-1', 'Ravi Mills', '50'], ['N-2', 'Ravi Mills', '60'], ['n-2', 'ravi mills', '61'], ['N-3', 'Nobody', '1'], ['N-4', 'Same Name', '1'], ['', 'Ravi Mills', '1']];
  const mapping = ['title', 'client', DUE];
  it('offers only lines with no row, once each, and never guesses a client', () => {
    const p = linesToAdd({ lines, mapping, rows, belongsTo: 'client', clients });
    assert.deepEqual(p.add, [{ title: 'N-1', clientId: 'c2' }, { title: 'N-2', clientId: 'c2' }]);
    assert.deepEqual(p.unknown, ['Nobody', 'Same Name']);
  });
  it('adds nothing for a register about tasks', () => assert.deepEqual(linesToAdd({ lines, mapping, rows, belongsTo: 'task', clients }).add, []));
  it('fills in the row of the right client', () => {
    const p = planFile({ lines, mapping, rows, columns: registerColumns(REG, COLS, [], true), valueOf: (r, c) => r.values[c] ?? null, rules: registerImport(REG) });
    assert.deepEqual(p.cells.map((c) => [c.rowId, c.value]), [[ROW.id, 900]]);
  });
});

describe('saving a register', () => {
  function make(over: Record<string, unknown> = {}) {
    const wrote: unknown[] = [];
    const service = makeRegisterService({
      getRegister: async () => REG, listPeople: async () => [{ user_id: 't', can_edit: true }], listColumns: async () => COLS, listStaffIds: async () => ['p1'],
      getRow: async () => ({ ...ROW, register_id: REG.id }), insertRows: async (_id, rows) => { wrote.push(rows); return rows.map(() => 'new'); },
      updateRow: async (_id, f) => { wrote.push(f); return true; }, saveValue: async (_r, c, v) => { wrote.push([c, v]); return true; }, ...over,
    });
    return { service, wrote };
  }
  it('saves what fits and says why the rest did not', async () => {
    const { service, wrote } = make();
    const [r] = await service.saveRows(TEAM, REG.id, [{ id: ROW.id, edits: [
      { columnId: 'title', seen: 'N-1', value: ' N-1A ' }, { columnId: DUE, seen: 500, value: 600 }, { columnId: PAID, seen: 1, value: 5 }, { columnId: LEFT, seen: null, value: 1 }, { columnId: WHO, seen: null, value: 'stranger' }, { columnId: 'client', seen: 'Asha Traders', value: 'X' },
    ] }]);
    assert.deepEqual(wrote, [{ title: 'N-1A' }, [DUE, '600']]);
    assert.deepEqual(r.clashed, [PAID]);
    assert.deepEqual(r.problems.map((p) => p.columnId).sort(), [LEFT, WHO, 'client'].sort());
  });
  it('says so when the database wrote nothing', async () => {
    const { service } = make({ saveValue: async () => false });
    const [r] = await service.saveRows(TEAM, REG.id, [{ id: ROW.id, edits: [{ columnId: DUE, seen: 500, value: 600 }] }]);
    assert.equal(r.problems.length, 1);
  });
  it('refuses a row of another register, and anybody who may not change this one', async () => {
    const { service } = make({ getRow: async () => ({ ...ROW, register_id: 'other' }) });
    const [r] = await service.saveRows(TEAM, REG.id, [{ id: ROW.id, edits: [{ columnId: DUE, seen: 500, value: 600 }] }]);
    assert.equal(r.problems.length, 1);
    await assert.rejects(service.saveRows({ id: 'x', role: 'team' }, REG.id, []));
  });
  it('wants the client a new row is about', async () => {
    const { service, wrote } = make();
    await assert.rejects(service.addRows(TEAM, REG.id, [{ title: 'N-9', clientId: null, taskId: null }]), /client/);
    await service.addRows(TEAM, REG.id, [{ title: 'N-9', clientId: 'c1', taskId: null }]);
    assert.equal(wrote.length, 1);
  });
});
