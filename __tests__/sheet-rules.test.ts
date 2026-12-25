import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { plainCell, readAmount, readCell, safeForExcel, showCell, type SheetColumn } from '../lib/services/sheet/cells';
import { parseClipboard, planPaste, toClipboard } from '../lib/services/sheet/clipboard';
import { formulaProblem, FormulaError, evaluate, parseFormula, readFormulas, toShown, toStored, workOut } from '../lib/services/sheet/formula';
import { arrange, totalsOf } from '../lib/services/sheet/arrange';

const col = (id: string, over: Partial<SheetColumn> = {}): SheetColumn => ({ id, label: id, kind: 'text', width: 100, locked: false, ...over });

describe('reading a cell', () => {
  it('amounts as written in India and as Excel copies them', () => {
    for (const [t, n] of [['₹1,25,000.00', 125000], ['Rs. 500', 500], ['1500/-', 1500], ['(250.5)', -250.5], ['.5', 0.5], [' 12 ', 12]] as const) assert.equal(readAmount(t), n, t);
    for (const t of ['abc', '1.2.3', '12 dollars', '--5', '1e5']) assert.equal(readAmount(t), null, t);
  });
  it('dates day first, and never a guess', () => {
    const d = col('d', { kind: 'date' });
    for (const [t, v] of [['05-01-2027', '2027-01-05'], ['5/1/2027', '2027-01-05'], ['05-Jan-27', '2027-01-05'], ['2027-01-05', '2027-01-05']]) assert.deepEqual(readCell(d, t), { ok: true, value: v });
    for (const t of ['31-02-2027', '05-01-27', 'soon']) assert.equal(readCell(d, t).ok, false, t);
  });
  it('people by full or first name, and says when two match', () => {
    const p = col('p', { kind: 'person', options: [{ value: 'u1', label: 'Asha Sample' }, { value: 'u2', label: 'Ravi One' }, { value: 'u3', label: 'Ravi Two' }] });
    assert.deepEqual(readCell(p, 'asha'), { ok: true, value: 'u1' });
    assert.deepEqual(readCell(p, 'Ravi Two'), { ok: true, value: 'u3' });
    assert.match((readCell(p, 'Ravi') as { error: string }).error, /More than one/);
    assert.equal(readCell(p, 'As').ok, false);
  });
  it('blank clears; long text is refused; choices ignore case', () => {
    assert.deepEqual(readCell(col('a', { kind: 'amount' }), '  '), { ok: true, value: null });
    assert.equal(readCell(col('t'), 'x'.repeat(501)).ok, false);
    assert.deepEqual(readCell(col('c', { kind: 'choice', options: [{ value: 'Call back', label: 'Call back' }] }), 'call BACK'), { ok: true, value: 'Call back' });
  });
  it('what is copied reads back as the same value', () => {
    for (const [c, v] of [[col('d', { kind: 'date' }), '2027-01-05'], [col('a', { kind: 'amount' }), 1234567.5], [col('p', { kind: 'person', options: [{ value: 'u1', label: 'Asha' }] }), 'u1']] as const) {
      assert.deepEqual(readCell(c, plainCell(c, v)), { ok: true, value: v });
    }
    assert.equal(showCell(col('a', { kind: 'amount' }), 1234567.5), '12,34,567.5');
  });
  it('text cannot run as a formula in Excel, and numbers are left alone', () => {
    assert.equal(safeForExcel('=HYPERLINK("x")'), '\'=HYPERLINK("x")');
    assert.equal(safeForExcel('@x'), "'@x");
    assert.deepEqual(readCell(col('t'), safeForExcel('=a+b')), { ok: true, value: '=a+b' });
    assert.equal(safeForExcel('-50'), '-50');
  });
});

describe('clipboard', () => {
  it('reads what Excel copies: quotes, tabs and line breaks inside a cell, and the last line break', () => {
    assert.deepEqual(parseClipboard('a\t"two\nlines"\r\n"say ""hi"""\tb\r\n'), [['a', 'two\nlines'], ['say "hi"', 'b']]);
    assert.deepEqual(parseClipboard('5" pipe\t"loose\nnext'), [['5" pipe', '"loose'], ['next']]);
    assert.deepEqual(parseClipboard('\t\nx\t'), [['', ''], ['x', '']]);
    const block = [['a\tb', 'c"d'], ['', 'e\nf']];
    assert.deepEqual(parseClipboard(toClipboard(block)), block);
  });
  const rows = [{ id: 'r1', a: 'x', n: 1 }, { id: 'r2', a: null, n: 2 }, { id: 'r3', a: null, n: 3 }];
  const columns = [col('a'), col('n', { kind: 'amount' }), col('lock', { locked: true, why: 'This comes from Tally' })];
  const valueOf = (r: any, c: string) => r[c] ?? null;
  const plan = (block: string[][], top: number, left: number, bottom = top, right = left) => planPaste({ block, box: { top, left, bottom, right }, rows, columns, valueOf });
  it('one cell fills the selection; a block goes from the first cell', () => {
    assert.deepEqual(plan([['z']], 0, 0, 2).cells.map((c) => [c.rowId, c.value]), [['r1', 'z'], ['r2', 'z'], ['r3', 'z']]);
    assert.deepEqual(plan([['p', '9'], ['q', '8']], 1, 0).cells.map((c) => [c.rowId, c.columnId, c.value]), [['r2', 'a', 'p'], ['r2', 'n', 9], ['r3', 'a', 'q'], ['r3', 'n', 8]]);
  });
  it('a locked cell and a wrong value are reported, the same value is skipped, and what falls outside is counted', () => {
    const p = plan([['x', 'oops', 'y'], ['new', '2', '']], 0, 0);
    assert.deepEqual(p.cells.map((c) => c.error ?? c.value), ['"oops" is not an amount', 'This comes from Tally', 'new']);
    assert.equal(p.same, 3);
    assert.equal(plan([['1'], ['2'], ['3']], 2, 0).outside, 2);
  });
  it('refuses more than 500 rows', () => assert.match(plan(Array.from({ length: 501 }, () => ['x']), 0, 0).error ?? '', /500/));
});

describe('formulas', () => {
  const read = (id: string) => ({ open: 1000, due: '2026-12-01', none: null, name: 'Sample' } as Record<string, any>)[id];
  const calc = (f: string) => evaluate(parseFormula(f), read, '2026-12-25');
  it('order of work, brackets, minus and comparisons', () => {
    assert.equal(calc('1+2*3'), 7);
    assert.equal(calc('(1+2)*3'), 9);
    assert.equal(calc('10-2-3'), 5);
    assert.equal(calc('8/4/2'), 1);
    assert.equal(calc('-2*3'), -6);
    assert.equal(calc('2*-3'), -6);
    assert.equal(calc('=[#open]*0.1'), 100);
    assert.equal(calc('IF([#open]>=500,1,2)'), 1);
    assert.equal(calc('IF([#name]="sample",1,2)'), 1);
  });
  it('functions', () => {
    assert.equal(calc('DAYS([#due],TODAY())'), 24);
    assert.equal(calc('DAYS([#none],TODAY())'), null);
    assert.equal(calc('ROUND(2.345,2)'), 2.35);
    assert.equal(calc('MAX(1,[#none],5)-MIN(3,2)'), 3);
  });
  it('mistakes are explained, and nothing outside the language is accepted', () => {
    for (const [f, m] of [['1/0', /zero/], ['[#name]+1', /not a number/], ['[#due]+1', /DAYS/], ['1+', /too early/], ['(1', /"\)" is missing/], ['1 2', /not expected/], ['EVAL(1)', /not a function/],
      ['constructor', /not a function/], ['1;2', /not understood/], ['IF(1,2)', /needs 3/], ['', /too early/], [`${'('.repeat(80)}1${')'.repeat(80)}`, /too deep/]] as const) {
      assert.throws(() => calc(f), (e: unknown) => e instanceof FormulaError && m.test(e.message), f);
    }
  });
  it('kept by id and shown by name, so a rename does not break it', () => {
    const stored = toStored('=[open AMOUNT] * 2 + IF("[x]"="", 1, 2)', [{ id: 'open', label: 'Open amount' }]);
    assert.equal(stored, '[#open] * 2 + IF("[x]"="", 1, 2)');
    assert.equal(toShown(stored, [{ id: 'open', label: 'Still open' }]), '[Still open] * 2 + IF("[x]"="", 1, 2)');
    assert.throws(() => toStored('[Nope]', []), /no column called "Nope"/);
  });
  it('a circle is refused when saving and shown as an error if one exists', () => {
    const usable = new Set(['a', 'b', 'open']);
    assert.match(formulaProblem('a', '[#b]+1', usable, new Map([['b', '[#a]']]))!, /itself/);
    assert.equal(formulaProblem('a', '[#b]+1', usable, new Map([['b', '[#open]']])), null);
    assert.match(formulaProblem(null, '[#zz]', usable, new Map())!, /cannot be used/);
    const out = workOut(readFormulas(new Map([['a', '[#b]+1'], ['b', '[#a]+1'], ['ok', '[#open]/3']])), read, '2026-12-25');
    assert.match((out.get('a') as { error: string }).error, /circle/);
    assert.deepEqual(out.get('ok'), { value: 333.33 });
  });
});

describe('arranging rows', () => {
  const columns = [col('name'), col('amt', { kind: 'amount', total: true }), col('due', { kind: 'date' })];
  const rows = [{ id: '1', name: 'B10', amt: 0.1, due: '2026-12-05' }, { id: '2', name: 'B2', amt: 0.2, due: null }, { id: '3', name: null, amt: 5, due: '2026-11-01' }];
  const valueOf = (r: any, c: string) => r[c];
  const run = (over: object) => arrange({ rows, columns, valueOf, search: '', searchIn: ['name'], filters: [], sort: null, groupBy: null, ...over });
  it('sorts numbers inside text properly, and keeps blanks last both ways', () => {
    assert.deepEqual(run({ sort: { columnId: 'name', dir: 'asc' } }).rows.map((r) => r.id), ['2', '1', '3']);
    assert.deepEqual(run({ sort: { columnId: 'name', dir: 'desc' } }).rows.map((r) => r.id), ['1', '2', '3']);
  });
  it('filters, and a half-typed or unknown filter hides nothing', () => {
    assert.deepEqual(run({ filters: [{ columnId: 'due', op: 'below', value: '01-12-2026' }] }).rows.map((r) => r.id), ['3']);
    assert.deepEqual(run({ filters: [{ columnId: 'due', op: 'blank', value: '' }] }).rows.map((r) => r.id), ['2']);
    assert.equal(run({ filters: [{ columnId: 'due', op: 'below', value: '01-' }, { columnId: 'gone', op: 'is', value: 'x' }] }).rows.length, 3);
    assert.deepEqual(run({ search: 'b1' }).rows.map((r) => r.id), ['1']);
  });
  it('groups with subtotals, blanks last, and adds up exactly', () => {
    const g = run({ groupBy: 'name' }).groups!;
    assert.deepEqual(g.map((x) => x.label), ['B2', 'B10', 'No name']);
    assert.equal(totalsOf(rows.slice(0, 2), columns, valueOf).amt, 0.3);
  });
});
