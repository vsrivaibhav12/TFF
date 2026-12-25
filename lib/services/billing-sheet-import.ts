// Bringing an Excel file into the billing sheet: lines find their bill by its number, and by the client when that is not enough. Pure.
import type { ImportRules } from '@/lib/services/sheet/import';

export const BILL_IMPORT: ImportRules = {
  key: 'bill', also: 'client', keyName: 'bill number', rowName: 'bill',
  none: 'No open bill you can see has this number', noneForAlso: 'No open bill you can see has this number for this client',
  many: 'More than one bill has this number. Include the client name column',
  aliases: { 'bill number': 'bill', 'bill no': 'bill', 'bill no.': 'bill', 'invoice number': 'bill', 'invoice no': 'bill', reference: 'bill', 'client name': 'client', party: 'client', 'party name': 'client', 'assigned to': 'person', 'next follow-up': 'next_call' },
};
