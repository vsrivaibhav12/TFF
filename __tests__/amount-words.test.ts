import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { amountInWords } from '@/lib/services/amount-words';

describe('amountInWords', () => {
  it('uses the Indian system', () => {
    assert.equal(amountInWords(26000), 'Twenty-six thousand rupees only');
    assert.equal(amountInWords(125000), 'One lakh twenty-five thousand rupees only');
    assert.equal(amountInWords(12345678), 'One crore twenty-three lakh forty-five thousand six hundred seventy-eight rupees only');
  });
  it('says paise and zero', () => {
    assert.equal(amountInWords(9629.63), 'Nine thousand six hundred twenty-nine rupees and sixty-three paise only');
    assert.equal(amountInWords(0), 'Zero rupees only');
  });
});
