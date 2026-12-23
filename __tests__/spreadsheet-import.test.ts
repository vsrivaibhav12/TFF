import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { parseClientsBuffer } from '@/lib/services/client-import-service';
import { parseTasksBuffer } from '@/lib/services/task-import-service';
import { createTaskSchema } from '@/lib/validation/schemas';

function workbook(rows: unknown[][], bookType: 'xlsx' | 'biff8'): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Sheet1');
  return XLSX.write(wb, { type: 'buffer', bookType });
}

describe('Spreadsheet imports read both Excel formats', () => {
  for (const [ext, bookType] of [['xlsx', 'xlsx'], ['xls', 'biff8']] as const) {
    it(`clients from .${ext}: text keeps leading zeros, long numbers stay whole, blank rows are skipped`, () => {
      const rows = parseClientsBuffer(
        workbook([
          ['Business Name', 'PAN', 'Phone', 'Pincode', 'Type'],
          ['Müller தமிழ் & Co', 'abcde1234f', 919876543210, '004101', 'Pvt Ltd'],
          [],
          ['Beta', 'bad', '00123', 641001, 'LLP'],
        ], bookType),
        `clients.${ext}`,
      );
      assert.equal(rows.length, 2);
      assert.equal(rows[0].business_name, 'Müller தமிழ் & Co');
      assert.equal(rows[0].pan, 'ABCDE1234F');
      assert.equal(rows[0].primary_contact_phone, '919876543210');
      assert.equal(rows[0].pincode, '004101');
      assert.equal(rows[0].category, 'pvt_ltd');
      assert.equal(rows[1].primary_contact_phone, '00123');
      assert.deepEqual(rows[1].errors, ['invalid PAN: BAD']);
    });

    it(`tasks from .${ext}: text dates and period keys arrive as typed`, () => {
      const rows = parseTasksBuffer(
        workbook([
          ['Client', 'Service', 'Priority', 'Year', 'Period', 'Due date'],
          ['Acme', 'GSTR-1', 'High', 2026, '2026-10', '2026-11-11'],
        ], bookType),
        `tasks.${ext}`,
      );
      assert.deepEqual(rows, [{
        row_index: 2, client_name: 'Acme', sub_service: 'GSTR-1', priority: 'high',
        period_year: '2026', period: '2026-10', due_date: '2026-11-11', errors: [],
      }]);
    });
  }
});

const BOM = '\uFEFF';

describe('CSV imports keep every cell as typed', () => {
  for (const [label, prefix] of [['without', ''], ['with', BOM]] as const) {
    it(`clients from .csv ${label} a byte order mark`, () => {
      const csv = `${prefix}Business Name,PAN,Phone,Pincode,Type,City\r\n`
        + '"Müller தமிழ், Sons & Co",abcde1234f,919876543210,004101,Pvt Ltd,Köln\r\n'
        + '\r\n'
        + 'Beta,bad,00123,641001,LLP,\r\n';
      const rows = parseClientsBuffer(Buffer.from(csv, 'utf8'), 'Clients.CSV');
      assert.equal(rows.length, 2);
      assert.equal(rows[0].business_name, 'Müller தமிழ், Sons & Co');
      assert.equal(rows[0].pan, 'ABCDE1234F');
      assert.equal(rows[0].primary_contact_phone, '919876543210');
      assert.equal(rows[0].pincode, '004101');
      assert.equal(rows[0].category, 'pvt_ltd');
      assert.equal(rows[0].city, 'Köln');
      assert.equal(rows[1].primary_contact_phone, '00123');
      assert.deepEqual(rows[1].errors, ['invalid PAN: BAD']);
    });

    it(`tasks from .csv ${label} a byte order mark`, () => {
      const csv = `${prefix}Client,Service,Priority,Year,Period,Due date\n`
        + 'Müller தமிழ்,GSTR-1,High,2026,2026-10,2026-11-11\n';
      assert.deepEqual(parseTasksBuffer(Buffer.from(csv, 'utf8'), 'tasks.csv'), [{
        row_index: 2, client_name: 'Müller தமிழ்', sub_service: 'GSTR-1', priority: 'high',
        period_year: '2026', period: '2026-10', due_date: '2026-11-11', errors: [],
      }]);
    });
  }

  it('a day-first date is left as typed, never read as month-first', () => {
    const rows = parseTasksBuffer(Buffer.from('Client,Service,Due date\nAcme,GSTR-1,11/12/2026\n'), 'tasks.csv');
    assert.equal(rows[0].due_date, '11/12/2026');
  });

  it('a CSV saved by Excel in the Windows encoding keeps its accents', () => {
    const rows = parseClientsBuffer(Buffer.from('Business Name,City\nMüller,Köln\n', 'latin1'), 'clients.csv');
    assert.equal(rows[0].business_name, 'Müller');
    assert.equal(rows[0].city, 'Köln');
  });
});

describe('Excel date cells become plain dates', () => {
  // Real date cells are numbers with a date format. Writing the number directly keeps
  // the machine's timezone out of the fixture.
  const date = (v: number, z = 'dd/mm/yyyy') => ({ t: 'n', v, z });

  for (const [ext, bookType] of [['xlsx', 'xlsx'], ['xls', 'biff8']] as const) {
    it(`tasks from .${ext}: a due date is YYYY-MM-DD and passes the task schema`, () => {
      const rows = parseTasksBuffer(
        workbook([
          ['Client', 'Service', 'Year', 'Period', 'Due date'],
          ['Acme', 'GSTR-1', 2026, 10, date(46337)],
          ['Acme', 'GSTR-1', 2026, 10, date(46337.75, 'd-mmm-yy h:mm')],
          ['Acme', 'GSTR-1', 2026, 10, date(46203, 'm/d/yy')],
          ['Acme', 'GSTR-1', 2026, 10, '2026-11-11'],
        ], bookType),
        `tasks.${ext}`,
      );
      assert.deepEqual(rows.map((r) => r.due_date), ['2026-11-11', '2026-11-11', '2026-06-30', '2026-11-11']);
      for (const r of rows) {
        assert.equal(createTaskSchema.shape.due_date.safeParse(r.due_date).success, true);
        assert.equal(r.period_year, '2026');
        assert.equal(r.period, '10');
      }
    });

    it(`tasks from .${ext}: a workbook that counts dates from 1904 is read correctly`, () => {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
        ['Client', 'Service', 'Due date'],
        ['Acme', 'GSTR-1', date(46337 - 1462)],
      ]), 'Sheet1');
      wb.Workbook = { WBProps: { date1904: true } };
      const rows = parseTasksBuffer(XLSX.write(wb, { type: 'buffer', bookType }), `tasks.${ext}`);
      assert.equal(rows[0].due_date, '2026-11-11');
    });
  }
});
