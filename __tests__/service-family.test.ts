import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serviceFamily, serviceLabel } from '../lib/services/service-family';

test('the firm\'s own service names fall into the right family', () => {
  const cases: Array<[string, string, string]> = [
    ['GSTR-3B', 'gst', 'GST'], ['GSTR 9 & 9C', 'gst', 'GST'], ['Other GST Services', 'gst', 'GST'],
    ['IT Filing', 'income_tax', 'IT'], ['IT Hearing Relate Service', 'income_tax', 'IT'], ['TDS Return', 'income_tax', 'TDS'], ['Tax audit', 'income_tax', 'IT'],
    ['AOC -4, MGT-7', 'roc', 'ROC'], ['Form 8', 'roc', 'ROC'], ['Form 11', 'roc', 'ROC'], ['LLP Registration', 'roc', 'ROC'],
    ['Project report', 'other', 'PR'], ['Audit', 'other', 'AUD'],
  ];
  for (const [name, family, label] of cases) assert.deepEqual([serviceFamily(name), serviceLabel(name)], [family, label], name);
  assert.deepEqual([serviceFamily(null), serviceLabel('')], ['other', '?']);
});
