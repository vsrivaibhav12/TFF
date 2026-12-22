import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { parseClientsBuffer } from '@/lib/services/client-import-service';
import { parseTasksBuffer } from '@/lib/services/task-import-service';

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
