import { describe, expect, it } from 'vitest';
import {
  formatInrFromPaise,
  paiseToDecimalString,
  paiseToNumber,
  parseMoneyInputToPaise,
} from '../../src/utils/money';
import {
  createPaymentSchema,
  updateServiceFeeSchema,
  voidPaymentSchema,
} from '../../src/validators/payment.validator';

describe('Phase 6 Money Utilities & Payment Validators', () => {
  it('performs exact paise parsing and INR formatting without floating-point drift', () => {
    const a = parseMoneyInputToPaise('100.10');
    const b = parseMoneyInputToPaise('200.20');
    expect(a).toBe(10010);
    expect(b).toBe(20020);
    expect(paiseToDecimalString((a ?? 0) + (b ?? 0))).toBe('300.30');
    expect(paiseToNumber((a ?? 0) + (b ?? 0))).toBe(300.3);
    expect(formatInrFromPaise(12345678)).toBe('₹1,23,456.78');
    expect(formatInrFromPaise(500000)).toBe('₹5,000.00');
  });

  it('rejects zero, negative, excessive amounts, and >2 decimal precision', () => {
    expect(parseMoneyInputToPaise(0)).toBeNull();
    expect(parseMoneyInputToPaise(-100)).toBeNull();
    expect(parseMoneyInputToPaise('0.00')).toBeNull();
    expect(parseMoneyInputToPaise('100.123')).toBeNull();
    expect(parseMoneyInputToPaise(100.129)).toBeNull();
    expect(parseMoneyInputToPaise('1e5')).toBeNull();
    expect(parseMoneyInputToPaise(100_000_001)).toBeNull();

    expect(parseMoneyInputToPaise(0, { allowZero: true })).toBe(0);
    expect(parseMoneyInputToPaise('0.00', { allowZero: true })).toBe(0);
    expect(parseMoneyInputToPaise(999.99)).toBe(99999);
  });

  it('validates createPaymentSchema, allocation sum, duplicate services, and strict officeId rejection', () => {
    const valid = createPaymentSchema.safeParse({
      clientId: 'cli_1',
      amount: '5000.50',
      paymentMethod: 'UPI',
      receivedAt: '2026-12-15',
      transactionReference: 'UTR12345',
      allocations: [
        { clientServiceId: 'svc_1', allocatedAmount: 3000 },
        { clientServiceId: 'svc_2', allocatedAmount: '2000.50' },
      ],
    });
    expect(valid.success).toBe(true);

    const spoofed = createPaymentSchema.safeParse({
      officeId: 'office_spoofed',
      clientId: 'cli_1',
      amount: 1000,
      paymentMethod: 'CASH',
      receivedAt: '2026-12-15',
    });
    expect(spoofed.success).toBe(false);

    const overAllocated = createPaymentSchema.safeParse({
      clientId: 'cli_1',
      amount: 1000,
      paymentMethod: 'CASH',
      receivedAt: '2026-12-15',
      allocations: [{ clientServiceId: 'svc_1', allocatedAmount: 1000.01 }],
    });
    expect(overAllocated.success).toBe(false);

    const duplicateSvc = createPaymentSchema.safeParse({
      clientId: 'cli_1',
      amount: 2000,
      paymentMethod: 'CASH',
      receivedAt: '2026-12-15',
      allocations: [
        { clientServiceId: 'svc_1', allocatedAmount: 500 },
        { clientServiceId: 'svc_1', allocatedAmount: 500 },
      ],
    });
    expect(duplicateSvc.success).toBe(false);

    const badMethod = createPaymentSchema.safeParse({
      clientId: 'cli_1',
      amount: 500,
      paymentMethod: 'CRYPTO',
      receivedAt: '2026-12-15',
    });
    expect(badMethod.success).toBe(false);
  });

  it('validates voidPaymentSchema and updateServiceFeeSchema', () => {
    expect(voidPaymentSchema.safeParse({ voidReason: '' }).success).toBe(false);
    expect(voidPaymentSchema.safeParse({ voidReason: 'ab' }).success).toBe(false);
    expect(
      voidPaymentSchema.safeParse({ voidReason: 'Duplicate cash entry' }).success
    ).toBe(true);

    expect(
      updateServiceFeeSchema.safeParse({ agreedFeeAmount: -50 }).success
    ).toBe(false);
    expect(
      updateServiceFeeSchema.safeParse({ agreedFeeAmount: 0 }).success
    ).toBe(true);
    expect(
      updateServiceFeeSchema.safeParse({ agreedFeeAmount: '7500.25' }).success
    ).toBe(true);
  });
});
