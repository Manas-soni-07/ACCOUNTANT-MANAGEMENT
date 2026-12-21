import { describe, expect, it } from 'vitest';
import {
  createITRSchema,
  isMatchingAssessmentYear,
  updateITRStatusSchema,
  updateITRVerificationSchema,
} from '../../src/validators/incomeTax.validator';

describe('Income Tax Validation & Normalization', () => {
  it('validates Financial Year to Assessment Year relationship', () => {
    expect(isMatchingAssessmentYear('2024-25', '2025-26')).toBe(true);
    expect(isMatchingAssessmentYear('2025-26', '2026-27')).toBe(true);
    expect(isMatchingAssessmentYear('2024-25', '2024-25')).toBe(false);
    expect(isMatchingAssessmentYear('2024-25', '2026-27')).toBe(false);
    expect(isMatchingAssessmentYear('2024-26', '2025-26')).toBe(false);
  });

  it('normalizes ITR return types, validates revision numbers, and rejects strict extra fields', () => {
    const parsed = createITRSchema.parse({
      clientId: 'client-1',
      returnType: 'itr-1',
      financialYear: '2024-25',
      assessmentYear: '2025-26',
      filingNature: 'ORIGINAL',
      dueDate: '2025-07-31',
      notes: '   ',
    });

    expect(parsed.returnType).toBe('ITR1');
    expect(parsed.notes).toBeNull();

    // Revision number not allowed on ORIGINAL
    expect(
      createITRSchema.safeParse({
        clientId: 'client-1',
        returnType: 'ITR1',
        financialYear: '2024-25',
        assessmentYear: '2025-26',
        filingNature: 'ORIGINAL',
        revisionNumber: 1,
        dueDate: '2025-07-31',
      }).success
    ).toBe(false);

    // Revision number >= 1 allowed on REVISED
    expect(
      createITRSchema.safeParse({
        clientId: 'client-1',
        returnType: 'ITR1',
        financialYear: '2024-25',
        assessmentYear: '2025-26',
        filingNature: 'REVISED',
        revisionNumber: 2,
        dueDate: '2025-12-31',
      }).success
    ).toBe(true);

    // Impossible date rejected
    expect(
      createITRSchema.safeParse({
        clientId: 'client-1',
        returnType: 'ITR1',
        financialYear: '2024-25',
        assessmentYear: '2025-26',
        filingNature: 'ORIGINAL',
        dueDate: '2025-02-30',
      }).success
    ).toBe(false);

    // Strict extra field officeId rejected
    expect(
      createITRSchema.safeParse({
        clientId: 'client-1',
        returnType: 'ITR1',
        financialYear: '2024-25',
        assessmentYear: '2025-26',
        filingNature: 'ORIGINAL',
        dueDate: '2025-07-31',
        officeId: 'spoof-office',
      }).success
    ).toBe(false);
  });

  it('requires filingDate and 15-digit acknowledgementNumber when marking FILED', () => {
    expect(
      updateITRStatusSchema.safeParse({
        filingStatus: 'FILED',
      }).success
    ).toBe(false);

    expect(
      updateITRStatusSchema.safeParse({
        filingStatus: 'FILED',
        filingDate: '2025-07-28',
        acknowledgementNumber: 'INVALID123',
      }).success
    ).toBe(false);

    const valid = updateITRStatusSchema.parse({
      filingStatus: 'FILED',
      filingDate: '2025-07-28',
      acknowledgementNumber: ' 451234567890123 ',
      confirmFiled: true,
    });
    expect(valid.acknowledgementNumber).toBe('451234567890123');
    expect(valid.filingDate).toBeInstanceOf(Date);
  });

  it('requires eVerificationDate and confirmation when marking VERIFIED', () => {
    expect(
      updateITRVerificationSchema.safeParse({
        eVerificationStatus: 'VERIFIED',
      }).success
    ).toBe(false);

    expect(
      updateITRVerificationSchema.safeParse({
        eVerificationStatus: 'VERIFIED',
        eVerificationDate: '2025-07-29',
        confirmVerified: false,
      }).success
    ).toBe(false);

    expect(
      updateITRVerificationSchema.safeParse({
        eVerificationStatus: 'VERIFIED',
        eVerificationDate: '2025-07-29',
        confirmVerified: true,
      }).success
    ).toBe(true);
  });
});
