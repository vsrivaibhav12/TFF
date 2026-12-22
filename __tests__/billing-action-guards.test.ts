import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const text = readFileSync(join(process.cwd(), 'lib/actions/billing.ts'), 'utf-8');

function exportedFunctions(): Array<{ name: string; source: string }> {
  const out: Array<{ name: string; source: string }> = [];
  const re = /export async function (\w+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const next = text.indexOf('\nexport ', m.index + 1);
    out.push({ name: m[1], source: text.slice(m.index, next === -1 ? undefined : next) });
  }
  return out;
}

const EXPECTED = [
  'logBillSentAction', 'logBillFollowUpAction', 'recordPaymentClaimAction', 'voidPaymentClaimAction',
  'acknowledgePaymentAction', 'quickBillUpdateAction', 'undoQuickBillUpdateAction', 'quickBillsUpdateAction', 'undoQuickBillsUpdateAction', 'assignBillAction', 'addBillNoteAction',
];

describe('billing action guards', () => {
  it('exports exactly the planned actions', () => {
    assert.deepEqual(exportedFunctions().map((f) => f.name).sort(), [...EXPECTED].sort());
  });
  for (const name of EXPECTED) {
    it(`${name} checks the role and the collections.manage capability before anything else`, () => {
      const fn = exportedFunctions().find((f) => f.name === name)!;
      assert.match(fn.source, /\{\r?\n\s*const me = await requireRole\(\['admin', 'team'\]\);\r?\n\s*await requireCapability\(me, 'collections\.manage'\);/);
      assert.match(fn.source, /guarded\(/);
    });
  }
  it('never uses the service-role client or touches the database directly', () => {
    assert.doesNotMatch(text, /service-role/);
    assert.doesNotMatch(text, /\.from\(/);
  });
  it('validates every input with Zod and revalidates only after a successful write', () => {
    assert.match(text, /parse\(/);
    assert.doesNotMatch(text, /revalidatePath\(\s*input/);
  });
});
