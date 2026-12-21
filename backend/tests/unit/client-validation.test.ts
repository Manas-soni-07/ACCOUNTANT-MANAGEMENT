import { describe, expect, it } from 'vitest';
import {
  createClientSchema,
  normalizeIndianMobile,
  updateClientSchema,
} from '../../src/validators/client.validator';

describe('Client Validation & Normalization', () => {
  it('normalizes Indian mobile numbers from +91, 91, and 0 prefixes', () => {
    expect(normalizeIndianMobile('+91 98765-43210')).toBe('9876543210');
    expect(normalizeIndianMobile('919876543210')).toBe('9876543210');
    expect(normalizeIndianMobile('09876543210')).toBe('9876543210');
    expect(normalizeIndianMobile('98765 43210')).toBe('9876543210');
  });

  it('normalizes optional empty strings to null and uppercases PAN/GSTIN/clientCode', () => {
    const parsed = createClientSchema.parse({
      clientCode: '  cl-101 ',
      name: '  Mehta Traders  ',
      mobile: '+91 98765 43210',
      alternateMobile: '',
      email: '  CONTACT@MEHTATRADERS.IN ',
      address: '  ',
      city: ' Mumbai ',
      state: 'Maharashtra',
      pincode: '400001',
      panNumber: ' abcde1234f ',
      gstin: ' 27abcde1234f1z5 ',
      clientType: 'BUSINESS',
      notes: '   ',
    });

    expect(parsed.clientCode).toBe('CL-101');
    expect(parsed.name).toBe('Mehta Traders');
    expect(parsed.mobile).toBe('9876543210');
    expect(parsed.alternateMobile).toBeNull();
    expect(parsed.email).toBe('contact@mehtatraders.in');
    expect(parsed.address).toBeNull();
    expect(parsed.city).toBe('Mumbai');
    expect(parsed.pincode).toBe('400001');
    expect(parsed.panNumber).toBe('ABCDE1234F');
    expect(parsed.gstin).toBe('27ABCDE1234F1Z5');
    expect(parsed.notes).toBeNull();
  });

  it('rejects invalid PAN, GSTIN, mobile, pincode, and client-supplied officeId', () => {
    expect(
      createClientSchema.safeParse({
        name: 'Test Client',
        mobile: '12345',
        clientType: 'INDIVIDUAL',
      }).success
    ).toBe(false);

    expect(
      createClientSchema.safeParse({
        name: 'Test Client',
        mobile: '9876543210',
        panNumber: 'INVALIDPAN',
        clientType: 'INDIVIDUAL',
      }).success
    ).toBe(false);

    expect(
      createClientSchema.safeParse({
        name: 'Test Client',
        mobile: '9876543210',
        gstin: '27INVALIDGSTIN1',
        clientType: 'BUSINESS',
      }).success
    ).toBe(false);

    expect(
      createClientSchema.safeParse({
        name: 'Test Client',
        mobile: '9876543210',
        pincode: '012345',
        clientType: 'INDIVIDUAL',
      }).success
    ).toBe(false);

    expect(
      createClientSchema.safeParse({
        name: 'Test Client',
        mobile: '9876543210',
        clientType: 'INDIVIDUAL',
        officeId: 'other-office',
      }).success
    ).toBe(false);
  });

  it('requires at least one field on updateClientSchema', () => {
    expect(updateClientSchema.safeParse({}).success).toBe(false);
    expect(updateClientSchema.safeParse({ city: 'Pune' }).success).toBe(true);
  });
});
