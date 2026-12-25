// Calculated columns: a small, safe formula language. Nothing here runs code; anything it does not know is an error. Pure.
// A formula is stored with column ids, [#id], so renaming a column does not break it, and shown with names, [Open amount].

export type FormulaValue = number | string | boolean | null;
type Node =
  | { t: 'value'; v: FormulaValue }
  | { t: 'column'; id: string }
  | { t: 'negative'; a: Node }
  | { t: 'op'; op: string; a: Node; b: Node }
  | { t: 'call'; name: string; args: Node[] };

export const FUNCTIONS = ['IF', 'MIN', 'MAX', 'ROUND', 'DAYS', 'TODAY'] as const;
const ARGS: Record<string, [number, number]> = { IF: [3, 3], MIN: [1, 20], MAX: [1, 20], ROUND: [1, 2], DAYS: [2, 2], TODAY: [0, 0] };
export class FormulaError extends Error {}

type Token = { k: 'num' | 'text' | 'col' | 'name' | 'op'; v: string };
function tokens(src: string): Token[] {
  const out: Token[] = [];
  const re = /\s+|(\d+\.?\d*|\.\d+)|"([^"]*)"|\[([^\]]+)\]|([A-Za-z]+)|(<=|>=|<>|[-+*/(),<>=])/y;
  while (re.lastIndex < src.length) {
    const at = re.lastIndex;
    const m = re.exec(src);
    if (!m) throw new FormulaError(`"${src.slice(at, at + 1)}" is not understood here`);
    if (m[1] !== undefined) out.push({ k: 'num', v: m[1] });
    else if (m[2] !== undefined) out.push({ k: 'text', v: m[2] });
    else if (m[3] !== undefined) out.push({ k: 'col', v: m[3].trim() });
    else if (m[4] !== undefined) out.push({ k: 'name', v: m[4].toUpperCase() });
    else if (m[5] !== undefined) out.push({ k: 'op', v: m[5] });
  }
  return out;
}

const POWER: Record<string, number> = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '+': 2, '-': 2, '*': 3, '/': 3 };

export function parseFormula(stored: string): Node {
  const list = tokens(stored.replace(/^\s*=/, ''));
  let i = 0;
  let depth = 0;
  const isOp = (v: string) => list[i]?.k === 'op' && list[i].v === v;
  const expect = (v: string) => { if (!isOp(v)) throw new FormulaError(`A "${v}" is missing`); i += 1; };
  const one = (): Node => {
    if ((depth += 1) > 50) throw new FormulaError('This formula is too deep');
    try {
      const t = list[i];
      if (!t) throw new FormulaError('The formula stops too early');
      i += 1;
      if (t.k === 'num') return { t: 'value', v: Number(t.v) };
      if (t.k === 'text') return { t: 'value', v: t.v };
      if (t.k === 'col') {
        if (!t.v.startsWith('#')) throw new FormulaError(`There is no column called "${t.v}"`);
        return { t: 'column', id: t.v.slice(1) };
      }
      if (t.k === 'name') {
        if (!(t.v in ARGS)) throw new FormulaError(`${t.v} is not a function here. Use ${FUNCTIONS.join(', ')}`);
        expect('(');
        const args: Node[] = [];
        if (!isOp(')')) { args.push(any(0)); while (isOp(',')) { i += 1; args.push(any(0)); } }
        expect(')');
        const [min, max] = ARGS[t.v];
        if (args.length < min || args.length > max) throw new FormulaError(`${t.v} needs ${min === max ? min : `${min} to ${max}`} ${max === 1 ? 'value' : 'values'}`);
        return { t: 'call', name: t.v, args };
      }
      if (t.v === '-') return { t: 'negative', a: any(4) };
      if (t.v === '(') { const a = any(0); expect(')'); return a; }
      throw new FormulaError(`"${t.v}" is not expected here`);
    } finally { depth -= 1; }
  };
  const any = (above: number): Node => {
    let a = one();
    while (list[i]?.k === 'op' && POWER[list[i].v] > above) {
      const op = list[i].v;
      i += 1;
      a = { t: 'op', op, a, b: any(POWER[op]) };
    }
    return a;
  };
  const tree = any(0);
  if (i < list.length) throw new FormulaError(`"${list[i].v}" is not expected here`);
  return tree;
}

export function columnsIn(n: Node): string[] {
  switch (n.t) {
    case 'column': return [n.id];
    case 'negative': return columnsIn(n.a);
    case 'op': return [...columnsIn(n.a), ...columnsIn(n.b)];
    case 'call': return n.args.flatMap(columnsIn);
    default: return [];
  }
}

const isDate = (v: FormulaValue): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const day = (v: string) => Date.parse(`${v}T00:00:00Z`) / 86_400_000;
function num(v: FormulaValue): number {
  if (v === null || v === '') return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  throw new FormulaError(isDate(v) ? 'Use DAYS to count between dates' : `"${v}" is not a number`);
}

/** The result, or a FormulaError in plain words. A blank amount counts as 0. */
export function evaluate(n: Node, read: (columnId: string) => FormulaValue, today: string): FormulaValue {
  const go = (x: Node): FormulaValue => {
    switch (x.t) {
      case 'value': return x.v;
      case 'column': return read(x.id);
      case 'negative': return -num(go(x.a));
      case 'op': {
        const a = go(x.a);
        const b = go(x.b);
        switch (x.op) {
          case '+': return num(a) + num(b);
          case '-': return num(a) - num(b);
          case '*': return num(a) * num(b);
          case '/': { const d = num(b); if (d === 0) throw new FormulaError('Divided by zero'); return num(a) / d; }
        }
        const text = typeof a === 'string' || typeof b === 'string';
        // A blank date or text is before everything and equal only to another blank.
        const l = text ? String(a ?? '').toLowerCase() : num(a);
        const r = text ? String(b ?? '').toLowerCase() : num(b);
        return x.op === '=' ? l === r : x.op === '<>' ? l !== r : x.op === '<' ? l < r : x.op === '>' ? l > r : x.op === '<=' ? l <= r : l >= r;
      }
      case 'call': {
        if (x.name === 'IF') { const c = go(x.args[0]); return (typeof c === 'string' ? c !== '' : !!c) ? go(x.args[1]) : go(x.args[2]); }
        const v = x.args.map(go);
        if (x.name === 'TODAY') return today;
        if (x.name === 'MIN') return Math.min(...v.map(num));
        if (x.name === 'MAX') return Math.max(...v.map(num));
        if (x.name === 'ROUND') { const p = 10 ** Math.max(0, Math.min(6, Math.round(num(v[1] ?? 0)))); return Math.round((num(v[0]) + Number.EPSILON) * p) / p; }
        if (v[0] === null || v[1] === null) return null;
        if (!isDate(v[0]) || !isDate(v[1])) throw new FormulaError('DAYS needs two dates, the earlier one first');
        return day(v[1]) - day(v[0]);
      }
    }
  };
  return go(n);
}

export interface NamedColumn { id: string; label: string }

/** [Open amount] as typed becomes [#id] for keeping. */
export function toStored(typed: string, columns: NamedColumn[]): string {
  return typed.replace(/^\s*=/, '').trim().replace(/"[^"]*"|\[([^\]]+)\]/g, (whole, name?: string) => {
    if (name === undefined) return whole;
    const hits = columns.filter((c) => c.label.trim().toLowerCase() === name.trim().toLowerCase());
    if (hits.length === 0) throw new FormulaError(`There is no column called "${name.trim()}"`);
    if (hits.length > 1) throw new FormulaError(`Two columns are called "${name.trim()}". Rename one first`);
    return `[#${hits[0].id}]`;
  });
}

export const toShown = (stored: string, columns: NamedColumn[]): string =>
  stored.replace(/\[#([^\]]+)\]/g, (_w, id: string) => `[${columns.find((c) => c.id === id)?.label ?? 'missing column'}]`);

/** What stops a formula from being saved, or null. `formulas` holds the others, by column id. */
export function formulaProblem(id: string | null, stored: string, usable: Set<string>, formulas: Map<string, string>): string | null {
  try {
    const seen = new Set<string>();
    const visit = (src: string): void => {
      for (const c of columnsIn(parseFormula(src))) {
        if (c === id) throw new FormulaError('A formula cannot use itself, directly or through another column');
        if (!usable.has(c)) throw new FormulaError('It uses a column that cannot be used in a formula');
        const next = formulas.get(c);
        if (next && !seen.has(c)) { seen.add(c); visit(next); }
      }
    };
    visit(stored);
    return null;
  } catch (e) {
    if (e instanceof FormulaError) return e.message;
    throw e;
  }
}

export type Worked = { value: number | null } | { error: string };

/** Work out every calculated column for one row. A circle or a mistake shows in its own cell and nowhere else. */
export function workOut(formulas: Map<string, Node | FormulaError>, read: (columnId: string) => FormulaValue, today: string): Map<string, Worked> {
  const done = new Map<string, Worked>();
  const busy = new Set<string>();
  const get = (id: string): FormulaValue => {
    const f = formulas.get(id);
    if (!f) return read(id);
    const r = calc(id, f);
    if ('error' in r) throw new FormulaError(r.error);
    return r.value;
  };
  const calc = (id: string, f: Node | FormulaError): Worked => {
    const had = done.get(id);
    if (had) return had;
    if (busy.has(id)) return { error: 'The formulas use each other in a circle' };
    busy.add(id);
    let out: Worked;
    try {
      if (f instanceof FormulaError) throw f;
      const v = evaluate(f, get, today);
      if (v === null || v === '') out = { value: null };
      else if (typeof v === 'string') out = { error: 'The result is not a number' };
      else out = Number.isFinite(num(v)) ? { value: Math.round((num(v) + Number.EPSILON) * 100) / 100 } : { error: 'The result is too large' };
    } catch (e) {
      if (!(e instanceof FormulaError)) throw e;
      out = { error: e.message };
    }
    busy.delete(id);
    done.set(id, out);
    return out;
  };
  for (const [id, f] of formulas) calc(id, f);
  return done;
}

export function readFormulas(stored: Map<string, string>): Map<string, Node | FormulaError> {
  const out = new Map<string, Node | FormulaError>();
  for (const [id, src] of stored) {
    try { out.set(id, parseFormula(src)); } catch (e) { if (!(e instanceof FormulaError)) throw e; out.set(id, e); }
  }
  return out;
}
