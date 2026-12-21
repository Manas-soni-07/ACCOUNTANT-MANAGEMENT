import { describe, expect, it } from 'vitest';
import {
  createCatalogueServiceSchema,
  createClientServiceSchema,
  updateClientServiceStatusSchema,
} from '../../src/validators/services.validator';

describe('Other Services Validation Unit Tests', () => {
  it('accepts valid catalogue service creation with MSME_UDYAM and rejects spoofed officeId', () => {
    const valid = createCatalogueServiceSchema.safeParse({
      category: 'MSME_UDYAM',
      serviceName: '  Udyam Renewal Check  ',
      description: '  Annual certificate verification  ',
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.serviceName).toBe('Udyam Renewal Check');
      expect(valid.data.description).toBe('Annual certificate verification');
    }

    const spoofed = createCatalogueServiceSchema.safeParse({
      officeId: 'other-office',
      category: 'OTHER',
      serviceName: 'Spoofed Service',
    });
    expect(spoofed.success).toBe(false);
  });

  it('rejects quarter without financialYear and dueDate earlier than receivedDate', () => {
    const missingFy = createClientServiceSchema.safeParse({
      clientId: 'cl_1',
      officeServiceId: 'svc_1',
      quarter: 'Q1',
      receivedDate: '2026-04-10',
    });
    expect(missingFy.success).toBe(false);

    const badDue = createClientServiceSchema.safeParse({
      clientId: 'cl_1',
      officeServiceId: 'svc_1',
      receivedDate: '2026-04-15',
      dueDate: '2026-04-10',
    });
    expect(badDue.success).toBe(false);
  });

  it('requires explicit confirmation & application reference for SUBMITTED and completionDate for COMPLETED', () => {
    const missingRef = updateClientServiceStatusSchema.safeParse({
      filingStatus: 'SUBMITTED',
      confirmSubmitted: true,
    });
    expect(missingRef.success).toBe(false);

    const unconfirmedSubmit = updateClientServiceStatusSchema.safeParse({
      filingStatus: 'SUBMITTED',
      applicationReference: 'ACK-2026-991',
      confirmSubmitted: false,
    });
    expect(unconfirmedSubmit.success).toBe(false);

    const validSubmit = updateClientServiceStatusSchema.safeParse({
      filingStatus: 'SUBMITTED',
      applicationReference: 'ACK-2026-991',
      confirmSubmitted: true,
    });
    expect(validSubmit.success).toBe(true);

    const missingCompletionDate = updateClientServiceStatusSchema.safeParse({
      filingStatus: 'COMPLETED',
      confirmCompleted: true,
    });
    expect(missingCompletionDate.success).toBe(false);

    const validComplete = updateClientServiceStatusSchema.safeParse({
      filingStatus: 'COMPLETED',
      completionDate: '2026-05-01',
      confirmCompleted: true,
    });
    expect(validComplete.success).toBe(true);
  });
});
