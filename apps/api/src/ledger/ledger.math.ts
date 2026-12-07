import * as crypto from 'crypto';

export interface EntryLeg {
  accountCode: string;
  direction: 'DEBIT' | 'CREDIT';
  amountCents: number;
}

export function buildTransferLegs(
  fromCode: string,
  toCode: string,
  amountCents: number,
  feeCents: number,
  feePoolCode = 'FEE_POOL',
): EntryLeg[] {
  if (amountCents <= 0) {
    throw new Error('amountCents must be positive');
  }
  if (feeCents < 0) {
    throw new Error('feeCents cannot be negative');
  }
  const legs: EntryLeg[] = [
    { accountCode: fromCode, direction: 'DEBIT', amountCents: amountCents + feeCents },
    { accountCode: toCode, direction: 'CREDIT', amountCents },
  ];
  if (feeCents > 0) {
    legs.push({ accountCode: feePoolCode, direction: 'CREDIT', amountCents: feeCents });
  }
  return legs;
}

export function verifyDoubleEntryBalance(legs: EntryLeg[]): boolean {
  const totalDebit = legs
    .filter((l) => l.direction === 'DEBIT')
    .reduce((acc, l) => acc + l.amountCents, 0);
  const totalCredit = legs
    .filter((l) => l.direction === 'CREDIT')
    .reduce((acc, l) => acc + l.amountCents, 0);
  return totalDebit > 0 && totalDebit === totalCredit;
}

export function computeRequestFingerprint(payload: Record<string, unknown>): string {
  const sorted = Object.keys(payload)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      acc[key] = payload[key];
      return acc;
    }, {});
  return crypto.createHash('sha256').update(JSON.stringify(sorted)).digest('hex');
}

export function signWebhookPayload(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function verifyWebhookSignature(
  payload: string,
  signature: string,
  secret: string,
): boolean {
  const expected = signWebhookPayload(payload, secret);
  const a = Buffer.from(signature, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
