import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { readSheetCells } from '@/lib/services/spreadsheet-rows';
import { parseCredentials, parseDsc, previewCredentials, previewDsc, SAMPLES, type CredentialRow, type DscRow } from '@/lib/services/vault-import';

const clients = [
  { id: 'c1', business_name: 'Sample Traders', pan: 'ABCDE1234F' },
  { id: 'c2', business_name: 'Twin Mills', pan: null },
  { id: 'c3', business_name: 'Twin Mills', pan: 'PQRSX9876Z' },
];
const xlsx = (rows: unknown[][], tweak?: (s: XLSX.WorkSheet) => void) => {
  const s = XLSX.utils.aoa_to_sheet(rows);
  tweak?.(s);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, s, 'A');
  return readSheetCells(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), 'a.xlsx');
};
const csv = (t: string) => readSheetCells(Buffer.from(t), 'a.csv');
const creds = (cells: ReturnType<typeof csv>, existing = [] as Parameters<typeof parseCredentials>[2]): CredentialRow[] => {
  const r = parseCredentials(cells, clients, existing);
  assert.ok(r.ok, r.ok ? '' : r.error);
  return r.rows;
};
const dsc = (cells: ReturnType<typeof csv>, existing = [] as Parameters<typeof parseDsc>[2]): DscRow[] => {
  const r = parseDsc(cells, clients, existing, '2026-12-23');
  assert.ok(r.ok, r.ok ? '' : r.error);
  return r.rows;
};

describe('importing portal logins', () => {
  it('reads one login for each row, finding the client by PAN however it is spaced', () => {
    const [r] = creds(csv('Client,PAN,Portal,User ID,Password\nAny name,abcde 1234 f,GST,trader1,Pa#ss 1\n'));
    assert.equal(r.status, 'ready');
    assert.deepEqual([r.client_id, r.client, r.portal_name, r.username, r.password], ['c1', 'Sample Traders', 'GST', 'trader1', 'Pa#ss 1']);
  });
  it('reads several portals side by side and skips the ones left blank', () => {
    const rows = creds(csv('Logins 2026,,,,\nName,GST User ID,GST Password,Income Tax User ID,Income Tax Password\nSample Traders,u1,p1,,\n'));
    assert.deepEqual(rows.map((r) => [r.row, r.portal_name, r.username, r.password]), [[3, 'GST', 'u1', 'p1']]);
    assert.equal(creds(csv('Name,Income Tax User ID,Income Tax Password\nSample Traders,u,p\n'))[0].portal_name, 'Income Tax');
  });
  it('never guesses between two clients', () => {
    const rows = creds(csv('Client,PAN,Portal,Username,Password\nTwin Mills,,GST,a,b\nNobody,,GST,a,b\nSample Traders,ZZZZZ1111Z,GST,a,b\n'));
    assert.deepEqual(rows.map((r) => [r.status, r.client_id]), [['error', null], ['error', null], ['error', null]]);
  });
  it('recognises logins already in the vault and repeats inside the file', () => {
    const rows = creds(csv('Client,Portal,Username,Password\nSample Traders,GST,U1,new\nSample Traders,MCA,x,1a\nSample Traders,mca,X,2b\n'), [{ id: 'old', client_id: 'c1', portal_name: 'gst', username: 'u1' }]);
    assert.deepEqual(rows.map((r) => [r.status, r.existing_id]), [['duplicate', 'old'], ['ready', null], ['error', null]]);
  });
  it('keeps zeros Excel shows, and warns when it cannot know', () => {
    const rows = creds(xlsx([['Client', 'Portal', 'Username', 'Password'], ['Sample Traders', 'A', 'u', 123], ['Sample Traders', 'B', 'u', 123]], (s) => { s.D2.z = '0000'; }));
    assert.equal(rows[0].password, '0123');
    assert.deepEqual(rows[0].problems, []);
    assert.equal(rows[1].password, '123');
    assert.match(rows[1].problems[0], /zero at the start/);
  });
  it('accepts only web links, so a stored link can never run a script', () => {
    const rows = creds(csv('Client,Portal,URL,Username,Password\nSample Traders,A,www.gst.gov.in,u,p\nSample Traders,B,javascript:alert(1),u,p\n'));
    assert.equal(rows[0].portal_url, 'https://www.gst.gov.in');
    assert.equal(rows[1].status, 'error');
  });
  it('says what is missing when the file is something else', () => {
    assert.equal(parseCredentials(csv('a,b\n1,2\n'), clients, []).ok, false);
    assert.equal(parseCredentials(csv('Client,PAN\nx,y\n'), clients, []).ok, false);
  });
});

describe('importing digital signatures', () => {
  it('fills the usual values, reads dates day first and marks lapsed ones expired', () => {
    const rows = dsc(csv('Client,Holder,Expiry,PIN\nSample Traders,A Person,05/06/2028,0123\nSample Traders,B Person,01-Apr-2025,\n'));
    assert.deepEqual([rows[0].dsc_class, rows[0].dsc_type, rows[0].expiry_date, rows[0].status_value, rows[0].pin], ['Class 3', 'eToken', '2028-06-05', 'active', '0123']);
    assert.deepEqual([rows[1].status_value, rows[1].pin, rows[1].certificate_serial, rows[1].issued_date], ['expired', null, null, null]);
  });
  it('reads real Excel dates', () => {
    const [r] = dsc(xlsx([['Client', 'Holder', 'Expiry date'], ['Sample Traders', 'A', new Date(Date.UTC(2028, 0, 31))]]));
    assert.equal(r.expiry_date, '2028-01-31');
  });
  it('finds repeats by serial number, or by holder and expiry', () => {
    const rows = dsc(csv('Client,Holder,Expiry,Serial\nSample Traders,A,01-01-2028,s 1\nSample Traders,B,01-01-2028,\nSample Traders,C,01-01-2028,S9\nSample Traders,D,01-01-2028,s9\n'),
      [{ client_id: 'c1', holder_name: 'X', expiry_date: '2027-01-01', certificate_serial: 'S1' }, { client_id: 'c1', holder_name: 'b', expiry_date: '2028-01-01', certificate_serial: null }]);
    assert.deepEqual(rows.map((r) => r.status), ['duplicate', 'duplicate', 'ready', 'error']);
  });
  it('refuses what it cannot read instead of guessing', () => {
    const rows = dsc(xlsx([['Client', 'Holder', 'Expiry', 'Class', 'Serial'], ['Sample Traders', 'A', 'March 2028', 'Class 3', 'a'], ['Sample Traders', 'B', '01-01-2028', 'Class 9', 'b'], ['Sample Traders', 'C', '01-01-2028', '', 12345678901234567890]]));
    assert.deepEqual(rows.map((r) => r.status), ['error', 'error', 'error']);
    assert.match(rows[2].problems[0], /shortened the serial number/);
  });
  it('keeps a long number Excel only shows as 1.23E+11, since its digits are all there', () => {
    const [r] = dsc(xlsx([['Client', 'Holder', 'Expiry', 'Serial'], ['Sample Traders', 'A', '01-01-2028', 123456789012]]));
    assert.deepEqual([r.status, r.certificate_serial], ['ready', '123456789012']);
    assert.equal(dsc(csv('Client,Holder,Expiry,Serial\nSample Traders,A,01-01-2028,1.23E+11\n'))[0].status, 'error');
  });
  it('the issued date must be before the expiry date, as the database insists', () => {
    const [r] = dsc(csv('Client,Holder,Issued,Expiry\nSample Traders,A,01-01-2028,01-01-2028\n'));
    assert.deepEqual([r.status, r.problems[0]], ['error', 'The issued date must be before the expiry date']);
  });
});

describe('secrets in an import', () => {
  it('the preview says a password or PIN is there and never shows it', () => {
    const c = JSON.stringify(previewCredentials('f', creds(csv('Client,Portal,Username,Password,Security answer\nSample Traders,GST,u,SECRET1,SECRET2\n'))));
    const d = JSON.stringify(previewDsc('f', dsc(csv('Client,Holder,Expiry,PIN,Password\nSample Traders,A,01-01-2028,SECRET1,SECRET2\n'))));
    for (const p of [c, d]) { assert.doesNotMatch(p, /SECRET/); assert.match(p, /Given/); }
  });
  it('the samples offered on the screen import cleanly', () => {
    const cells = (rows: readonly (readonly string[])[]) => csv(rows.map((r) => r.join(',')).join('\n').replace('GST, MCA', '"GST, MCA"'));
    assert.equal(creds(cells(SAMPLES.credentials))[0].status, 'ready');
    assert.equal(dsc(cells([SAMPLES.dsc[0], SAMPLES.dsc[1].map((v) => (v === 'GST, MCA' ? '"GST, MCA"' : v))].map((r) => [...r])).map((r) => r))[0].holder_name, 'Sample Holder');
  });
});

describe('saving a digital signature by hand', () => {
  const src = readFileSync('lib/actions/dsc.ts', 'utf8');
  it('keeps the client on a new one, and only drops it when changing one', () => {
    const update = src.indexOf('if (id) {');
    assert.ok(src.indexOf('delete payload.client_id') > update && src.indexOf('delete payload.client_id') < src.indexOf('payload.created_by'));
  });
});
