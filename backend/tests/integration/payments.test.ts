import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { enableAllFeaturesForLegacyTest } from '../helpers/featureFlags';
import { createInMemoryPrisma } from '../helpers/inMemoryPrisma';

const mockPrisma = createInMemoryPrisma();

vi.mock('../../src/config/prisma', () => ({
  prisma: mockPrisma,
  checkDatabaseHealth: async () => true,
  disconnectDatabase: async () => {},
}));

let createApp: typeof import('../../src/app').createApp;

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  enableAllFeaturesForLegacyTest();
  process.env.DATABASE_URL = 'mysql://test:test@localhost:4000/accountpro';
  process.env.JWT_ACCESS_SECRET =
    'test-access-secret-must-be-at-least-32-characters-long';
  process.env.JWT_REFRESH_SECRET =
    'test-refresh-secret-must-be-at-least-32-characters-long';
  process.env.BCRYPT_ROUNDS = '4';

  const mod = await import('../../src/app');
  createApp = mod.createApp;
});

beforeEach(() => {
  mockPrisma._reset();
});

async function setupOfficeWithTeam(
  app: ReturnType<typeof createApp>,
  slug: string
) {
  const regRes = await request(app)
    .post('/api/v1/auth/register-office')
    .send({
      officeName: `${slug} Tax & Advisory`,
      officeEmail: `office-${slug}@payments.test`,
      officePhone: '9876501234',
      officeAddress: '101 MG Road, Bengaluru',
      ownerName: `${slug} Owner`,
      ownerEmail: `owner-${slug}@payments.test`,
      password: 'StrongPass1',
    });

  const ownerToken = regRes.body.data.tokens.accessToken as string;
  const ownerId = regRes.body.data.user.id as string;
  const officeId = regRes.body.data.office.id as string;

  const accCreate = await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      fullName: `${slug} Accountant`,
      email: `acc-${slug}@payments.test`,
      password: 'UserPass1',
      role: 'ACCOUNTANT',
    });
  const accountantId = accCreate.body.data.user.id as string;

  const staffCreate = await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      fullName: `${slug} Staff`,
      email: `staff-${slug}@payments.test`,
      password: 'UserPass1',
      role: 'STAFF',
    });
  const staffId = staffCreate.body.data.user.id as string;

  const accLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `acc-${slug}@payments.test`, password: 'UserPass1' });
  const staffLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `staff-${slug}@payments.test`, password: 'UserPass1' });

  return {
    officeId,
    ownerId,
    ownerToken,
    accountantId,
    accountantToken: accLogin.body.data.tokens.accessToken as string,
    staffId,
    staffToken: staffLogin.body.data.tokens.accessToken as string,
  };
}

async function createClient(
  app: ReturnType<typeof createApp>,
  token: string,
  name: string,
  panNumber = 'ABCDE1234F'
) {
  const res = await request(app)
    .post('/api/v1/clients')
    .set('Authorization', `Bearer ${token}`)
    .send({
      name,
      mobile: '9876543210',
      panNumber,
      clientType: 'BUSINESS',
    });
  expect(res.status).toBe(201);
  return res.body.data.client;
}

async function createClientService(
  app: ReturnType<typeof createApp>,
  token: string,
  clientId: string,
  serviceNameMatch: string
) {
  const catRes = await request(app)
    .get('/api/v1/services/catalogue')
    .set('Authorization', `Bearer ${token}`);
  expect(catRes.status).toBe(200);

  const item = catRes.body.data.catalogue.find((c: any) =>
    c.serviceName.toLowerCase().includes(serviceNameMatch.toLowerCase())
  );
  expect(item).toBeDefined();

  const res = await request(app)
    .post('/api/v1/services')
    .set('Authorization', `Bearer ${token}`)
    .send({
      clientId,
      officeServiceId: item.id,
      ...(item.category === 'TDS' && item.serviceName.startsWith('Form')
        ? { financialYear: '2025-26', quarter: 'Q1' }
        : {}),
      receivedDate: '2026-12-01',
      dueDate: '2026-12-20',
    });
  expect(res.status).toBe(201);
  return res.body.data.service;
}

describe('AccountPro Phase 6 API - Client Payments Management & Multi-Tenant Security', () => {
  describe('Authentication & Role Permissions', () => {
    it('returns 401 for unauthenticated requests across all payment endpoints', async () => {
      const app = createApp();
      const endpoints: Array<[string, string]> = [
        ['get', '/api/v1/payments/stats'],
        ['get', '/api/v1/payments/outstanding'],
        ['get', '/api/v1/payments/recent'],
        ['get', '/api/v1/payments/clients/cli_1/summary'],
        ['get', '/api/v1/payments/clients/cli_1/history'],
        ['patch', '/api/v1/payments/services/svc_1/fee'],
        ['post', '/api/v1/payments'],
        ['get', '/api/v1/payments'],
        ['get', '/api/v1/payments/pay_1'],
        ['get', '/api/v1/payments/pay_1/receipt'],
        ['patch', '/api/v1/payments/pay_1/void'],
      ];

      for (const [method, url] of endpoints) {
        const res = await (request(app) as any)[method](url);
        expect(res.status).toBe(401);
      }
    });

    it('denies STAFF with 403 on all payment endpoints and restricts voiding to OWNER', async () => {
      const app = createApp();
      const office = await setupOfficeWithTeam(app, 'rbac');
      const client = await createClient(app, office.ownerToken, 'ABC Traders');
      const svc = await createClientService(
        app,
        office.ownerToken,
        client.id,
        'Udyam registration'
      );

      // STAFF gets 403 across all endpoints
      const staffRes = await Promise.all([
        request(app)
          .get('/api/v1/payments/stats')
          .set('Authorization', `Bearer ${office.staffToken}`),
        request(app)
          .get('/api/v1/payments')
          .set('Authorization', `Bearer ${office.staffToken}`),
        request(app)
          .post('/api/v1/payments')
          .set('Authorization', `Bearer ${office.staffToken}`)
          .send({}),
        request(app)
          .patch(`/api/v1/payments/services/${svc.id}/fee`)
          .set('Authorization', `Bearer ${office.staffToken}`)
          .send({ agreedFeeAmount: 1500 }),
        request(app)
          .get(`/api/v1/payments/clients/${client.id}/summary`)
          .set('Authorization', `Bearer ${office.staffToken}`),
        request(app)
          .patch('/api/v1/payments/pay_1/void')
          .set('Authorization', `Bearer ${office.staffToken}`)
          .send({ voidReason: 'Not allowed' }),
      ]);

      for (const res of staffRes) {
        expect(res.status).toBe(403);
      }

      // ACCOUNTANT can set fee and create payment, but CANNOT void payment (403)
      const feeRes = await request(app)
        .patch(`/api/v1/payments/services/${svc.id}/fee`)
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({ agreedFeeAmount: 2500 });
      expect(feeRes.status).toBe(200);

      const payRes = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({
          clientId: client.id,
          amount: 1000,
          paymentMethod: 'CASH',
          receivedAt: '2026-12-15',
          allocations: [{ clientServiceId: svc.id, allocatedAmount: 1000 }],
        });
      expect(payRes.status).toBe(201);
      const paymentId = payRes.body.data.payment.id as string;

      const accVoidRes = await request(app)
        .patch(`/api/v1/payments/${paymentId}/void`)
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({ voidReason: 'Entered twice' });
      expect(accVoidRes.status).toBe(403);
    });
  });

  describe('Validation, Exact Decimals, Partial Payments, Allocations & Advances', () => {
    it('rejects invalid amounts, decimal precision >2, invalid methods, over-allocations, and cross-client allocations', async () => {
      const app = createApp();
      const office = await setupOfficeWithTeam(app, 'val');
      const client1 = await createClient(app, office.ownerToken, 'ABC Traders', 'ABCDE1234F');
      const client2 = await createClient(app, office.ownerToken, 'XYZ Co', 'XYZAB5678G');

      const svc1 = await createClientService(
        app,
        office.ownerToken,
        client1.id,
        'Udyam registration'
      );
      const svc2 = await createClientService(
        app,
        office.ownerToken,
        client2.id,
        'PAN correction'
      );

      await request(app)
        .patch(`/api/v1/payments/services/${svc1.id}/fee`)
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({ agreedFeeAmount: 5000 });
      await request(app)
        .patch(`/api/v1/payments/services/${svc2.id}/fee`)
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({ agreedFeeAmount: 3000 });

      // Zero / negative / >2 decimal precision / invalid method
      const badAmounts = [0, -100, '125.123', 999_999_999];
      for (const bad of badAmounts) {
        const res = await request(app)
          .post('/api/v1/payments')
          .set('Authorization', `Bearer ${office.ownerToken}`)
          .send({
            clientId: client1.id,
            amount: bad,
            paymentMethod: 'CASH',
            receivedAt: '2026-12-15',
          });
        expect(res.status).toBe(400);
      }

      const badMethodRes = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({
          clientId: client1.id,
          amount: 1000,
          paymentMethod: 'BITCOIN',
          receivedAt: '2026-12-15',
        });
      expect(badMethodRes.status).toBe(400);

      // Allocation exceeds payment amount
      const exceedPayRes = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({
          clientId: client1.id,
          amount: 1000,
          paymentMethod: 'UPI',
          receivedAt: '2026-12-15',
          allocations: [{ clientServiceId: svc1.id, allocatedAmount: 1500 }],
        });
      expect(exceedPayRes.status).toBe(400);

      // Allocation exceeds service outstanding fee
      const exceedFeeRes = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({
          clientId: client1.id,
          amount: 6000,
          paymentMethod: 'BANK_TRANSFER',
          receivedAt: '2026-12-15',
          allocations: [{ clientServiceId: svc1.id, allocatedAmount: 5500 }],
        });
      expect(exceedFeeRes.status).toBe(400);

      // Cross-client allocation rejection
      const crossClientAlloc = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({
          clientId: client1.id,
          amount: 1000,
          paymentMethod: 'CASH',
          receivedAt: '2026-12-15',
          allocations: [{ clientServiceId: svc2.id, allocatedAmount: 500 }],
        });
      expect(crossClientAlloc.status).toBe(400);
    });

    it('supports partial payments, multi-service allocations, unallocated advances, exact decimal sums, and dashboard stats', async () => {
      const app = createApp();
      const office = await setupOfficeWithTeam(app, 'calc');
      const client = await createClient(app, office.ownerToken, 'ABC Traders');

      const svcA = await createClientService(
        app,
        office.ownerToken,
        client.id,
        'Udyam registration'
      );
      const svcB = await createClientService(
        app,
        office.ownerToken,
        client.id,
        'PAN correction'
      );

      // Fees: ₹5,000.00 + ₹3,000.50 = ₹8,000.50
      await request(app)
        .patch(`/api/v1/payments/services/${svcA.id}/fee`)
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({ agreedFeeAmount: '5000.00' });
      await request(app)
        .patch(`/api/v1/payments/services/${svcB.id}/fee`)
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({ agreedFeeAmount: '3000.50' });

      // Payment 1: Cash ₹2,000.00 allocated partially to svcA
      const p1 = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({
          clientId: client.id,
          amount: 2000,
          paymentMethod: 'CASH',
          receivedAt: '2026-12-10',
          allocations: [{ clientServiceId: svcA.id, allocatedAmount: 2000 }],
        });
      expect(p1.status).toBe(201);
      expect(p1.body.data.payment.receiptNumber).toBe('RCPT-2026-0001');
      expect(p1.body.data.payment.unallocatedAmount).toBe(0);

      // Payment 2: UPI ₹3,500.25 -> ₹1,500.00 to svcA, ₹1,000.25 to svcB, ₹1,000.00 left as unallocated advance
      const p2 = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({
          clientId: client.id,
          amount: 3500.25,
          paymentMethod: 'UPI',
          transactionReference: 'UPI99887766',
          receivedAt: '2026-12-15',
          notes: 'Partial settlement + advance',
          allocations: [
            { clientServiceId: svcA.id, allocatedAmount: 1500 },
            { clientServiceId: svcB.id, allocatedAmount: 1000.25 },
          ],
        });
      expect(p2.status).toBe(201);
      expect(p2.body.data.payment.receiptNumber).toBe('RCPT-2026-0002');
      expect(p2.body.data.payment.allocatedTotal).toBe(2500.25);
      expect(p2.body.data.payment.unallocatedAmount).toBe(1000);

      // Payment 3: Cheque ₹500.00 fully unallocated advance
      const p3 = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({
          clientId: client.id,
          amount: 500,
          paymentMethod: 'CHEQUE',
          transactionReference: 'CHQ-441122',
          receivedAt: '2026-12-16',
        });
      expect(p3.status).toBe(201);
      expect(p3.body.data.payment.unallocatedAmount).toBe(500);

      // Verify Client Summary:
      // Total Fees: 8000.50
      // Total Received: 2000 + 3500.25 + 500 = 6000.25
      // Total Allocated: 2000 + 2500.25 = 4500.25
      // Unallocated Advance: 1500.00
      // Outstanding: (5000 - 3500) + (3000.50 - 1000.25) = 1500 + 2000.25 = 3500.25
      // Note: unallocated advance (1500) is NOT deducted from outstanding (3500.25)!
      const summaryRes = await request(app)
        .get(`/api/v1/payments/clients/${client.id}/summary`)
        .set('Authorization', `Bearer ${office.ownerToken}`);
      expect(summaryRes.status).toBe(200);
      expect(summaryRes.body.data.summary.totalServiceFees).toBe(8000.5);
      expect(summaryRes.body.data.summary.totalReceived).toBe(6000.25);
      expect(summaryRes.body.data.summary.totalAllocated).toBe(4500.25);
      expect(summaryRes.body.data.summary.totalUnallocatedAdvance).toBe(1500);
      expect(summaryRes.body.data.summary.outstandingAmount).toBe(3500.25);

      // Verify stats endpoint & date filtering
      const statsAllRes = await request(app)
        .get('/api/v1/payments/stats')
        .set('Authorization', `Bearer ${office.ownerToken}`);
      expect(statsAllRes.status).toBe(200);
      expect(statsAllRes.body.data.stats.totalReceived).toBe(6000.25);
      expect(statsAllRes.body.data.stats.totalOutstandingFees).toBe(3500.25);
      expect(statsAllRes.body.data.stats.totalUnallocatedAdvances).toBe(1500);
      expect(statsAllRes.body.data.stats.paymentCount).toBe(3);
      expect(statsAllRes.body.data.stats.cashReceived).toBe(2000);
      expect(statsAllRes.body.data.stats.upiReceived).toBe(3500.25);
      expect(statsAllRes.body.data.stats.chequeReceived).toBe(500);

      const statsRangeRes = await request(app)
        .get('/api/v1/payments/stats?dateFrom=2026-12-15&dateTo=2026-12-15')
        .set('Authorization', `Bearer ${office.ownerToken}`);
      expect(statsRangeRes.status).toBe(200);
      expect(statsRangeRes.body.data.stats.totalReceived).toBe(3500.25);
      expect(statsRangeRes.body.data.stats.paymentCount).toBe(1);

      // Verify Receipt endpoint & no sensitive leaks
      const receiptRes = await request(app)
        .get(`/api/v1/payments/${p2.body.data.payment.id}/receipt`)
        .set('Authorization', `Bearer ${office.accountantToken}`);
      expect(receiptRes.status).toBe(200);
      const receipt = receiptRes.body.data.receipt;
      expect(receipt.receiptNumber).toBe('RCPT-2026-0002');
      expect(receipt.office.name).toBe('calc Tax & Advisory');
      expect(receipt.client.name).toBe('ABC Traders');
      expect(receipt.amount).toBe(3500.25);
      expect(receipt.currency).toBe('INR');
      expect(receipt.allocations).toHaveLength(2);
      expect(receipt.unallocatedAdvance).toBe(1000);
      expect(receipt.acknowledgementNotice).toContain('Manual fee acknowledgement');
      expect(receipt.officeId).toBeUndefined();
      expect(receipt.clientId).toBeUndefined();

      // Verify search, method filter, and pagination on list
      const searchRes = await request(app)
        .get('/api/v1/payments?search=RCPT-2026-0002')
        .set('Authorization', `Bearer ${office.ownerToken}`);
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.data.payments).toHaveLength(1);

      const pageRes = await request(app)
        .get('/api/v1/payments?page=1&limit=2')
        .set('Authorization', `Bearer ${office.ownerToken}`);
      expect(pageRes.status).toBe(200);
      expect(pageRes.body.data.payments).toHaveLength(2);
      expect(pageRes.body.data.pagination.total).toBe(3);
      expect(pageRes.body.data.pagination.hasNextPage).toBe(true);
    });
  });

  describe('Concurrent Receipt Generation, Void Workflow, Fee Reduction & Audit Logs', () => {
    it('generates unique sequential receipt numbers safely under concurrent requests', async () => {
      const app = createApp();
      const office = await setupOfficeWithTeam(app, 'conc');
      const client = await createClient(app, office.ownerToken, 'Concurrent Client');

      const responses = await Promise.all(
        [1, 2, 3, 4, 5].map((idx) =>
          request(app)
            .post('/api/v1/payments')
            .set('Authorization', `Bearer ${office.ownerToken}`)
            .send({
              clientId: client.id,
              amount: 100 * idx,
              paymentMethod: 'CASH',
              receivedAt: '2026-12-15',
            })
        )
      );

      for (const res of responses) {
        expect(res.status).toBe(201);
      }

      const receipts = responses.map((r) => r.body.data.payment.receiptNumber as string);
      expect(new Set(receipts).size).toBe(5);
    });

    it('voids payment safely, reverses allocations in totals, prevents duplicate void, and logs audit events', async () => {
      const app = createApp();
      const office = await setupOfficeWithTeam(app, 'void');
      const client = await createClient(app, office.ownerToken, 'Voidable Client');
      const svc = await createClientService(
        app,
        office.ownerToken,
        client.id,
        'Udyam registration'
      );

      await request(app)
        .patch(`/api/v1/payments/services/${svc.id}/fee`)
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({ agreedFeeAmount: 4000 });

      const payRes = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({
          clientId: client.id,
          amount: 2500,
          paymentMethod: 'BANK_TRANSFER',
          receivedAt: '2026-12-15',
          allocations: [{ clientServiceId: svc.id, allocatedAmount: 2000 }],
        });
      expect(payRes.status).toBe(201);
      const paymentId = payRes.body.data.payment.id as string;

      // Void without reason fails validation
      const missingReason = await request(app)
        .patch(`/api/v1/payments/${paymentId}/void`)
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({});
      expect(missingReason.status).toBe(400);

      // Void succeeds for OWNER
      const voidRes = await request(app)
        .patch(`/api/v1/payments/${paymentId}/void`)
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({ voidReason: 'Cheque bounced / wrong entry' });
      expect(voidRes.status).toBe(200);
      expect(voidRes.body.data.payment.status).toBe('VOIDED');
      expect(voidRes.body.data.payment.voidReason).toBe('Cheque bounced / wrong entry');

      // Duplicate void is rejected with 409
      const dupVoid = await request(app)
        .patch(`/api/v1/payments/${paymentId}/void`)
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({ voidReason: 'Second void attempt' });
      expect(dupVoid.status).toBe(409);

      // Totals exclude voided payment and outstanding returns to 4000
      const summaryRes = await request(app)
        .get(`/api/v1/payments/clients/${client.id}/summary`)
        .set('Authorization', `Bearer ${office.ownerToken}`);
      expect(summaryRes.status).toBe(200);
      expect(summaryRes.body.data.summary.totalReceived).toBe(0);
      expect(summaryRes.body.data.summary.totalAllocated).toBe(0);
      expect(summaryRes.body.data.summary.totalUnallocatedAdvance).toBe(0);
      expect(summaryRes.body.data.summary.outstandingAmount).toBe(4000);
      expect(summaryRes.body.data.summary.voidedPaymentCount).toBe(1);

      // History preserves the voided payment
      const historyRes = await request(app)
        .get(`/api/v1/payments/clients/${client.id}/history`)
        .set('Authorization', `Bearer ${office.ownerToken}`);
      expect(historyRes.status).toBe(200);
      expect(historyRes.body.data.payments).toHaveLength(1);
      expect(historyRes.body.data.payments[0].status).toBe('VOIDED');

      // Audit logs contain SERVICE_FEE_UPDATED, PAYMENT_CREATED, PAYMENT_VOIDED
      const actions = mockPrisma._state.auditLogs.map((l) => l.action);
      expect(actions).toContain('SERVICE_FEE_UPDATED');
      expect(actions).toContain('PAYMENT_CREATED');
      expect(actions).toContain('PAYMENT_VOIDED');
    });

    it('flags service for review without negative outstanding when fee is reduced below received amount', async () => {
      const app = createApp();
      const office = await setupOfficeWithTeam(app, 'feeflag');
      const client = await createClient(app, office.ownerToken, 'Fee Reduction Client');
      const svc = await createClientService(
        app,
        office.ownerToken,
        client.id,
        'Udyam registration'
      );

      await request(app)
        .patch(`/api/v1/payments/services/${svc.id}/fee`)
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({ agreedFeeAmount: 5000 });

      await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({
          clientId: client.id,
          amount: 4000,
          paymentMethod: 'CASH',
          receivedAt: '2026-12-15',
          allocations: [{ clientServiceId: svc.id, allocatedAmount: 4000 }],
        });

      // Reduce fee from 5000 to 3000 (below already allocated 4000)
      const reduceRes = await request(app)
        .patch(`/api/v1/payments/services/${svc.id}/fee`)
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({ agreedFeeAmount: 3000, notes: 'Fee discount approved' });
      expect(reduceRes.status).toBe(200);
      expect(reduceRes.body.data.serviceFee.outstandingAmount).toBe(0);
      expect(reduceRes.body.data.serviceFee.isFeeBelowAllocated).toBe(true);
      expect(reduceRes.body.data.serviceFee.overAllocatedAmount).toBe(1000);

      const summaryRes = await request(app)
        .get(`/api/v1/payments/clients/${client.id}/summary`)
        .set('Authorization', `Bearer ${office.ownerToken}`);
      expect(summaryRes.body.data.summary.outstandingAmount).toBe(0);
      expect(summaryRes.body.data.summary.servicesNeedingReviewCount).toBe(1);
    });
  });

  describe('Multi-Tenant Cross-Office Isolation', () => {
    it('returns 404 on cross-office access, blocks cross-office linking, and rejects officeId spoofing', async () => {
      const app = createApp();
      const officeA = await setupOfficeWithTeam(app, 'alpha');
      const officeB = await setupOfficeWithTeam(app, 'beta');

      const clientA = await createClient(app, officeA.ownerToken, 'Alpha Client');
      const clientB = await createClient(app, officeB.ownerToken, 'Beta Client');
      const svcA = await createClientService(
        app,
        officeA.ownerToken,
        clientA.id,
        'Udyam registration'
      );
      const svcB = await createClientService(
        app,
        officeB.ownerToken,
        clientB.id,
        'Udyam registration'
      );

      await request(app)
        .patch(`/api/v1/payments/services/${svcB.id}/fee`)
        .set('Authorization', `Bearer ${officeB.ownerToken}`)
        .send({ agreedFeeAmount: 3000 });

      const bPayRes = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${officeB.ownerToken}`)
        .send({
          clientId: clientB.id,
          amount: 1500,
          paymentMethod: 'UPI',
          receivedAt: '2026-12-15',
          allocations: [{ clientServiceId: svcB.id, allocatedAmount: 1500 }],
        });
      expect(bPayRes.status).toBe(201);
      const bPaymentId = bPayRes.body.data.payment.id as string;

      // Spoofed officeId in body is rejected
      const spoofedRes = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          officeId: officeB.officeId,
          clientId: clientA.id,
          amount: 500,
          paymentMethod: 'CASH',
          receivedAt: '2026-12-15',
        });
      expect(spoofedRes.status).toBe(400);

      // Office A cannot create payment for Office B client -> 404
      const crossClientPay = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          clientId: clientB.id,
          amount: 500,
          paymentMethod: 'CASH',
          receivedAt: '2026-12-15',
        });
      expect(crossClientPay.status).toBe(404);

      // Office A cannot allocate to Office B service -> 404
      const crossServiceAlloc = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          clientId: clientA.id,
          amount: 500,
          paymentMethod: 'CASH',
          receivedAt: '2026-12-15',
          allocations: [{ clientServiceId: svcB.id, allocatedAmount: 500 }],
        });
      expect(crossServiceAlloc.status).toBe(404);

      // Office A cannot read/void/receipt Office B payment, client summary/history, or service fee -> 404
      const crossReads = await Promise.all([
        request(app)
          .get(`/api/v1/payments/${bPaymentId}`)
          .set('Authorization', `Bearer ${officeA.ownerToken}`),
        request(app)
          .get(`/api/v1/payments/${bPaymentId}/receipt`)
          .set('Authorization', `Bearer ${officeA.ownerToken}`),
        request(app)
          .patch(`/api/v1/payments/${bPaymentId}/void`)
          .set('Authorization', `Bearer ${officeA.ownerToken}`)
          .send({ voidReason: 'Cross-office attack' }),
        request(app)
          .get(`/api/v1/payments/clients/${clientB.id}/summary`)
          .set('Authorization', `Bearer ${officeA.ownerToken}`),
        request(app)
          .get(`/api/v1/payments/clients/${clientB.id}/history`)
          .set('Authorization', `Bearer ${officeA.ownerToken}`),
        request(app)
          .patch(`/api/v1/payments/services/${svcB.id}/fee`)
          .set('Authorization', `Bearer ${officeA.ownerToken}`)
          .send({ agreedFeeAmount: 9999 }),
      ]);

      for (const res of crossReads) {
        expect(res.status).toBe(404);
      }

      // Office A stats only see Office A data (0 received)
      const officeAStats = await request(app)
        .get('/api/v1/payments/stats')
        .set('Authorization', `Bearer ${officeA.ownerToken}`);
      expect(officeAStats.status).toBe(200);
      expect(officeAStats.body.data.stats.totalReceived).toBe(0);
      expect(officeAStats.body.data.stats.totalOutstandingFees).toBe(0);
      expect(svcA.id).toBeDefined();
    });
  });
});
