import {
  buildTransferLegs,
  verifyDoubleEntryBalance,
  computeRequestFingerprint,
  signWebhookPayload,
  verifyWebhookSignature,
} from './ledger.math';

describe('LedgerCore Financial Invariants', () => {
  it('creates balanced double-entry legs with fee', () => {
    const legs = buildTransferLegs('USER_ALICE', 'MERCHANT_MAIN', 5000, 150);
    expect(legs).toHaveLength(3);
    expect(verifyDoubleEntryBalance(legs)).toBe(true);
  });

  it('detects unbalanced legs', () => {
    expect(
      verifyDoubleEntryBalance([
        { accountCode: 'A', direction: 'DEBIT', amountCents: 1000 },
        { accountCode: 'B', direction: 'CREDIT', amountCents: 900 },
      ]),
    ).toBe(false);
  });

  it('produces identical SHA-256 fingerprint regardless of key order', () => {
    const h1 = computeRequestFingerprint({ fromCode: 'A', toCode: 'B', amountCents: 100 });
    const h2 = computeRequestFingerprint({ amountCents: 100, toCode: 'B', fromCode: 'A' });
    expect(h1).toBe(h2);
  });

  it('signs and verifies HMAC-SHA256 webhooks securely', () => {
    const payload = JSON.stringify({ event: 'transfer.committed', amountCents: 2500 });
    const secret = 'test_secret';
    const sig = signWebhookPayload(payload, secret);
    expect(verifyWebhookSignature(payload, sig, secret)).toBe(true);
    expect(verifyWebhookSignature(payload, sig, 'wrong_secret')).toBe(false);
  });
});
