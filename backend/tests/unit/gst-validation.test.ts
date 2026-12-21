import { describe, expect, it } from 'vitest';
import {
  createGSTRegistrationSchema,
  createGSTReturnSchema,
  isValidFinancialYear,
  isValidTaxPeriodForFrequency,
  parseCalendarDate,
  updateGSTReturnStatusSchema,
} from '../../src/validators/gst.validator';

describe('GST Validation & Normalization', () => {
  it('validates Indian financial year format YYYY-YY', () => {
    expect(isValidFinancialYear('2025-26')).toBe(true);
    expect(isValidFinancialYear('2024-25')).toBe(true);
    expect(isValidFinancialYear('2025-27')).toBe(false);
    expect(isValidFinancialYear('2025-25')).toBe(false);
    expect(isValidFinancialYear('25-26')).toBe(false);
  });

  it('validates tax period compatibility with filing frequency', () => {
    expect(isValidTaxPeriodForFrequency('MONTHLY', 'APR')).toBe(true);
    expect(isValidTaxPeriodForFrequency('MONTHLY', 'Q1')).toBe(false);
    expect(isValidTaxPeriodForFrequency('QUARTERLY', 'Q1')).toBe(true);
    expect(isValidTaxPeriodForFrequency('QUARTERLY', 'APR')).toBe(false);
    expect(isValidTaxPeriodForFrequency('ANNUALLY', 'ANNUAL')).toBe(true);
    expect(isValidTaxPeriodForFrequency('ANNUALLY', 'Q4')).toBe(false);
  });

  it('rejects impossible calendar dates like Feb 30', () => {
    expect(parseCalendarDate('2025-05-11')).toBeInstanceOf(Date);
    expect(parseCalendarDate('2025-02-30')).toBeNull();
    expect(parseCalendarDate('not-a-date')).toBeNull();
  });

  it('normalizes GSTIN, returnType, taxPeriod, and rejects strict extra fields', () => {
    const reg = createGSTRegistrationSchema.parse({
      clientId: 'client-1',
      gstin: ' 27abcde1234f1z5 ',
      legalName: '  Mehta Enterprises  ',
      tradeName: '',
      registrationType: 'REGULAR',
    });
    expect(reg.gstin).toBe('27ABCDE1234F1Z5');
    expect(reg.legalName).toBe('Mehta Enterprises');
    expect(reg.tradeName).toBeNull();

    const ret = createGSTReturnSchema.parse({
      gstRegistrationId: 'reg-1',
      returnType: 'gstr-1',
      filingFrequency: 'MONTHLY',
      financialYear: '2025-26',
      taxPeriod: 'apr',
      dueDate: '2025-05-11',
    });
    expect(ret.returnType).toBe('GSTR1');
    expect(ret.taxPeriod).toBe('APR');

    expect(
      createGSTRegistrationSchema.safeParse({
        clientId: 'client-1',
        gstin: '27ABCDE1234F1Z5',
        officeId: 'spoofed-office',
      }).success
    ).toBe(false);
  });

  it('requires filingDate and valid ARN when marking status FILED', () => {
    expect(
      updateGSTReturnStatusSchema.safeParse({
        filingStatus: 'FILED',
      }).success
    ).toBe(false);

    expect(
      updateGSTReturnStatusSchema.safeParse({
        filingStatus: 'FILED',
        filingDate: '2025-05-10',
        arn: 'BAD',
      }).success
    ).toBe(false);

    const valid = updateGSTReturnStatusSchema.parse({
      filingStatus: 'FILED',
      filingDate: '2025-05-10',
      arn: ' aa2705250123456 ',
      confirmFiled: true,
    });
    expect(valid.arn).toBe('AA2705250123456');
    expect(valid.filingDate).toBeInstanceOf(Date);
  });
});
