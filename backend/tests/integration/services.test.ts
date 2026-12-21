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
      officeName: `${slug} Advisory LLP`,
      officeEmail: `office-${slug}@services.test`,
      ownerName: `${slug} Owner`,
      ownerEmail: `owner-${slug}@services.test`,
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
      email: `acc-${slug}@services.test`,
      password: 'UserPass1',
      role: 'ACCOUNTANT',
    });
  const accountantId = accCreate.body.data.user.id as string;

  const staffCreate = await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      fullName: `${slug} Staff`,
      email: `staff-${slug}@services.test`,
      password: 'UserPass1',
      role: 'STAFF',
    });
  const staffId = staffCreate.body.data.user.id as string;

  const accLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `acc-${slug}@services.test`, password: 'UserPass1' });
  const staffLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `staff-${slug}@services.test`, password: 'UserPass1' });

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
  name: string
) {
  const res = await request(app)
    .post('/api/v1/clients')
    .set('Authorization', `Bearer ${token}`)
    .send({
      name,
      mobile: '9876543210',
      panNumber: 'ABCDE1234F',
      clientType: 'BUSINESS',
    });
  expect(res.status).toBe(201);
  return res.body.data.client;
}

function isoDateDaysFromToday(offsetDays: number): string {
  const now = new Date();
  const dt = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays)
  );
  return dt.toISOString().slice(0, 10);
}

describe('AccountPro Phase 5 API - Other Services Management & Multi-Tenant Security', () => {
  describe('Authentication & RBAC', () => {
    it('rejects unauthenticated requests across all services endpoints with 401', async () => {
      const app = createApp();
      const endpoints: Array<[string, string]> = [
        ['get', '/api/v1/services/assignees'],
        ['get', '/api/v1/services/stats'],
        ['get', '/api/v1/services/upcoming'],
        ['get', '/api/v1/services/overdue'],
        ['get', '/api/v1/services/catalogue'],
        ['post', '/api/v1/services/catalogue'],
        ['get', '/api/v1/services/catalogue/cat_1'],
        ['patch', '/api/v1/services/catalogue/cat_1'],
        ['patch', '/api/v1/services/catalogue/cat_1/status'],
        ['get', '/api/v1/services'],
        ['post', '/api/v1/services'],
        ['get', '/api/v1/services/srv_1'],
        ['patch', '/api/v1/services/srv_1'],
        ['patch', '/api/v1/services/srv_1/status'],
      ];

      for (const [method, url] of endpoints) {
        const res = await (request(app) as any)[method](url);
        expect(res.status).toBe(401);
      }
    });

    it('denies STAFF access with 403 and restricts catalogue mutations to OWNER', async () => {
      const app = createApp();
      const office = await setupOfficeWithTeam(app, 'rbac');

      const staffReads = await Promise.all([
        request(app)
          .get('/api/v1/services/stats')
          .set('Authorization', `Bearer ${office.staffToken}`),
        request(app)
          .get('/api/v1/services/catalogue')
          .set('Authorization', `Bearer ${office.staffToken}`),
        request(app)
          .get('/api/v1/services')
          .set('Authorization', `Bearer ${office.staffToken}`),
        request(app)
          .post('/api/v1/services')
          .set('Authorization', `Bearer ${office.staffToken}`)
          .send({}),
      ]);
      for (const res of staffReads) {
        expect(res.status).toBe(403);
      }

      // Accountant can view catalogue & assignees, but cannot mutate catalogue
      const accViewCat = await request(app)
        .get('/api/v1/services/catalogue')
        .set('Authorization', `Bearer ${office.accountantToken}`);
      expect(accViewCat.status).toBe(200);
      expect(accViewCat.body.data.catalogue.length).toBeGreaterThanOrEqual(18);

      const firstItemId = accViewCat.body.data.catalogue[0].id as string;

      const accCreateCat = await request(app)
        .post('/api/v1/services/catalogue')
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({
          category: 'OTHER',
          serviceName: 'DSC Renewal',
        });
      expect(accCreateCat.status).toBe(403);

      const accUpdateCat = await request(app)
        .patch(`/api/v1/services/catalogue/${firstItemId}`)
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({ description: 'Should be denied' });
      expect(accUpdateCat.status).toBe(403);

      const accStatusCat = await request(app)
        .patch(`/api/v1/services/catalogue/${firstItemId}/status`)
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({ isActive: false });
      expect(accStatusCat.status).toBe(403);
    });
  });

  describe('Service Catalogue & Snapshot Preservation', () => {
    it('creates, updates, and deactivates catalogue entries without losing historical service snapshots', async () => {
      const app = createApp();
      const office = await setupOfficeWithTeam(app, 'catalogue');
      const client = await createClient(app, office.ownerToken, 'Apollo Traders');

      // Create custom OTHER service
      const createCatRes = await request(app)
        .post('/api/v1/services/catalogue')
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({
          category: 'OTHER',
          serviceName: 'IEC Code Registration',
          description: 'DGFT Importer-Exporter Code filing support',
        });
      expect(createCatRes.status).toBe(201);
      const customCatId = createCatRes.body.data.catalogueItem.id as string;

      // Duplicate in same category is rejected with 409
      const dupCatRes = await request(app)
        .post('/api/v1/services/catalogue')
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({
          category: 'OTHER',
          serviceName: 'IEC Code Registration',
        });
      expect(dupCatRes.status).toBe(409);

      // Create client service using custom catalogue entry
      const createSvcRes = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({
          clientId: client.id,
          officeServiceId: customCatId,
          receivedDate: isoDateDaysFromToday(-2),
          dueDate: isoDateDaysFromToday(5),
          notes: 'Initial IEC request',
        });
      expect(createSvcRes.status).toBe(201);
      const serviceId = createSvcRes.body.data.service.id as string;
      expect(createSvcRes.body.data.service.serviceNameSnapshot).toBe(
        'IEC Code Registration'
      );

      // OWNER renames and deactivates the catalogue entry
      const renameRes = await request(app)
        .patch(`/api/v1/services/catalogue/${customCatId}`)
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({ serviceName: 'IEC Registration Updated' });
      expect(renameRes.status).toBe(200);
      expect(renameRes.body.data.catalogueItem.serviceName).toBe(
        'IEC Registration Updated'
      );

      const deactivateRes = await request(app)
        .patch(`/api/v1/services/catalogue/${customCatId}/status`)
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({ isActive: false });
      expect(deactivateRes.status).toBe(200);
      expect(deactivateRes.body.data.catalogueItem.isActive).toBe(false);

      // Historical client service retains original snapshot & remains accessible
      const getHistRes = await request(app)
        .get(`/api/v1/services/${serviceId}`)
        .set('Authorization', `Bearer ${office.accountantToken}`);
      expect(getHistRes.status).toBe(200);
      expect(getHistRes.body.data.service.serviceNameSnapshot).toBe(
        'IEC Code Registration'
      );

      // New work cannot use deactivated catalogue entry
      const createOnInactiveRes = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({
          clientId: client.id,
          officeServiceId: customCatId,
          receivedDate: isoDateDaysFromToday(0),
        });
      expect(createOnInactiveRes.status).toBe(400);
    });
  });

  describe('TDS Recurring Quarters, Duplicate Prevention, Search, Filters & Workflow', () => {
    it('supports recurring TDS quarterly services while blocking exact active TDS duplicates', async () => {
      const app = createApp();
      const office = await setupOfficeWithTeam(app, 'tds');
      const client = await createClient(app, office.ownerToken, 'Zenith Infra Pvt Ltd');

      const catRes = await request(app)
        .get('/api/v1/services/catalogue?category=TDS')
        .set('Authorization', `Bearer ${office.ownerToken}`);
      const form26q = catRes.body.data.catalogue.find(
        (item: any) => item.serviceName === 'Form 26Q'
      );
      expect(form26q).toBeDefined();

      const panCatRes = await request(app)
        .get('/api/v1/services/catalogue?category=PAN')
        .set('Authorization', `Bearer ${office.ownerToken}`);
      const panCorrection = panCatRes.body.data.catalogue.find(
        (item: any) => item.serviceName === 'PAN correction'
      );
      expect(panCorrection).toBeDefined();

      // Missing FY/quarter for Form 26Q is rejected
      const missingQuarter = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({
          clientId: client.id,
          officeServiceId: form26q.id,
          financialYear: '2025-26',
          receivedDate: isoDateDaysFromToday(-10),
        });
      expect(missingQuarter.status).toBe(400);

      // Q1 and Q2 TDS services succeed
      const q1Res = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({
          clientId: client.id,
          officeServiceId: form26q.id,
          financialYear: '2025-26',
          quarter: 'Q1',
          receivedDate: isoDateDaysFromToday(-15),
          dueDate: isoDateDaysFromToday(-2),
          assignedToId: office.accountantId,
        });
      expect(q1Res.status).toBe(201);

      const q2Res = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({
          clientId: client.id,
          officeServiceId: form26q.id,
          financialYear: '2025-26',
          quarter: 'Q2',
          receivedDate: isoDateDaysFromToday(-3),
          dueDate: isoDateDaysFromToday(6),
          assignedToId: office.ownerId,
        });
      expect(q2Res.status).toBe(201);

      // Duplicate active Q1 for same client, Form 26Q, and FY 2025-26 is rejected with 409
      const dupQ1Res = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({
          clientId: client.id,
          officeServiceId: form26q.id,
          financialYear: '2025-26',
          quarter: 'Q1',
          receivedDate: isoDateDaysFromToday(-1),
        });
      expect(dupQ1Res.status).toBe(409);

      // Multiple PAN correction requests for same client are allowed
      const pan1 = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({
          clientId: client.id,
          officeServiceId: panCorrection.id,
          receivedDate: isoDateDaysFromToday(-5),
          dueDate: isoDateDaysFromToday(4),
        });
      expect(pan1.status).toBe(201);

      const pan2 = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({
          clientId: client.id,
          officeServiceId: panCorrection.id,
          receivedDate: isoDateDaysFromToday(-1),
          dueDate: isoDateDaysFromToday(10),
        });
      expect(pan2.status).toBe(201);
    });

    it('tracks workflow status transitions, completion dates, search/filter/pagination, stats, upcoming and overdue', async () => {
      const app = createApp();
      const office = await setupOfficeWithTeam(app, 'workflow');
      const client = await createClient(app, office.ownerToken, 'Kaveri Foods');

      const catRes = await request(app)
        .get('/api/v1/services/catalogue')
        .set('Authorization', `Bearer ${office.ownerToken}`);
      const tds24q = catRes.body.data.catalogue.find(
        (c: any) => c.serviceName === 'Form 24Q'
      );
      const udyam = catRes.body.data.catalogue.find(
        (c: any) => c.serviceName === 'Udyam registration'
      );
      const tanNew = catRes.body.data.catalogue.find(
        (c: any) => c.serviceName === 'New TAN application'
      );

      // 1) Overdue TDS work
      const s1 = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({
          clientId: client.id,
          officeServiceId: tds24q.id,
          financialYear: '2025-26',
          quarter: 'Q3',
          receivedDate: isoDateDaysFromToday(-12),
          dueDate: isoDateDaysFromToday(-3),
          assignedToId: office.accountantId,
        });
      expect(s1.status).toBe(201);

      // 2) Upcoming Udyam work -> move to SUBMITTED -> COMPLETED
      const s2 = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({
          clientId: client.id,
          officeServiceId: udyam.id,
          receivedDate: isoDateDaysFromToday(-5),
          dueDate: isoDateDaysFromToday(5),
          assignedToId: office.accountantId,
        });
      expect(s2.status).toBe(201);
      const udyamSvcId = s2.body.data.service.id as string;

      // 3) Upcoming TAN work
      const s3 = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({
          clientId: client.id,
          officeServiceId: tanNew.id,
          receivedDate: isoDateDaysFromToday(-2),
          dueDate: isoDateDaysFromToday(7),
          assignedToId: office.ownerId,
        });
      expect(s3.status).toBe(201);

      // Staff assignment is rejected
      const badAssign = await request(app)
        .patch(`/api/v1/services/${udyamSvcId}`)
        .set('Authorization', `Bearer ${office.ownerToken}`)
        .send({ assignedToId: office.staffId });
      expect(badAssign.status).toBe(400);

      // Completion date earlier than received date is rejected
      const badCompDate = await request(app)
        .patch(`/api/v1/services/${udyamSvcId}/status`)
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({
          filingStatus: 'COMPLETED',
          completionDate: isoDateDaysFromToday(-10),
          confirmCompleted: true,
        });
      expect(badCompDate.status).toBe(400);

      // Mark SUBMITTED with application reference
      const submitRes = await request(app)
        .patch(`/api/v1/services/${udyamSvcId}/status`)
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({
          filingStatus: 'SUBMITTED',
          applicationReference: 'UDYAM-MH-01-0098123',
          confirmSubmitted: true,
        });
      expect(submitRes.status).toBe(200);
      expect(submitRes.body.data.service.filingStatus).toBe('SUBMITTED');
      expect(submitRes.body.data.service.applicationReference).toBe(
        'UDYAM-MH-01-0098123'
      );

      // Mark COMPLETED with completion date
      const completeRes = await request(app)
        .patch(`/api/v1/services/${udyamSvcId}/status`)
        .set('Authorization', `Bearer ${office.accountantToken}`)
        .send({
          filingStatus: 'COMPLETED',
          completionDate: isoDateDaysFromToday(0),
          confirmCompleted: true,
          notes: 'Certificate delivered to client',
        });
      expect(completeRes.status).toBe(200);
      expect(completeRes.body.data.service.filingStatus).toBe('COMPLETED');
      expect(completeRes.body.data.service.completionDate).not.toBeNull();

      // Search by applicationReference & filter by category + pagination
      const searchAppRef = await request(app)
        .get('/api/v1/services?search=UDYAM-MH-01')
        .set('Authorization', `Bearer ${office.ownerToken}`);
      expect(searchAppRef.status).toBe(200);
      expect(searchAppRef.body.data.services).toHaveLength(1);

      const page1 = await request(app)
        .get('/api/v1/services?page=1&limit=2')
        .set('Authorization', `Bearer ${office.ownerToken}`);
      expect(page1.status).toBe(200);
      expect(page1.body.data.services).toHaveLength(2);
      expect(page1.body.data.pagination.hasNextPage).toBe(true);
      expect(page1.body.data.pagination.total).toBe(3);

      // Stats, upcoming, and overdue
      const [statsRes, upcomingRes, overdueRes] = await Promise.all([
        request(app)
          .get('/api/v1/services/stats')
          .set('Authorization', `Bearer ${office.ownerToken}`),
        request(app)
          .get('/api/v1/services/upcoming?days=14')
          .set('Authorization', `Bearer ${office.ownerToken}`),
        request(app)
          .get('/api/v1/services/overdue')
          .set('Authorization', `Bearer ${office.ownerToken}`),
      ]);

      expect(statsRes.status).toBe(200);
      expect(statsRes.body.data.stats.totalServices).toBe(3);
      expect(statsRes.body.data.stats.completedServices).toBe(1);
      expect(statsRes.body.data.stats.overdueServices).toBe(1);
      expect(statsRes.body.data.stats.byCategory.TDS).toBe(1);
      expect(statsRes.body.data.stats.byCategory.MSME_UDYAM).toBe(1);
      expect(statsRes.body.data.stats.byCategory.TAN).toBe(1);

      expect(upcomingRes.status).toBe(200);
      expect(upcomingRes.body.data.services).toHaveLength(1);
      expect(overdueRes.status).toBe(200);
      expect(overdueRes.body.data.services).toHaveLength(1);
    });
  });

  describe('Multi-Tenant Cross-Office Isolation', () => {
    it('prevents cross-office access, cross-office client/catalogue/assignee linking, and rejects officeId spoofing', async () => {
      const app = createApp();
      const officeA = await setupOfficeWithTeam(app, 'alpha');
      const officeB = await setupOfficeWithTeam(app, 'beta');

      const clientA = await createClient(app, officeA.ownerToken, 'Alpha Client');
      const clientB = await createClient(app, officeB.ownerToken, 'Beta Client');

      const catARes = await request(app)
        .get('/api/v1/services/catalogue')
        .set('Authorization', `Bearer ${officeA.ownerToken}`);
      const catBRes = await request(app)
        .get('/api/v1/services/catalogue')
        .set('Authorization', `Bearer ${officeB.ownerToken}`);
      const itemA = catARes.body.data.catalogue.find(
        (i: any) => i.serviceName === 'Udyam registration'
      );
      const itemB = catBRes.body.data.catalogue.find(
        (i: any) => i.serviceName === 'Udyam registration'
      );

      // Spoofed officeId in body is rejected
      const spoofedBody = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          officeId: officeB.officeId,
          clientId: clientA.id,
          officeServiceId: itemA.id,
          receivedDate: isoDateDaysFromToday(0),
        });
      expect(spoofedBody.status).toBe(400);

      // Office A cannot link Office B client -> 404
      const crossClient = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          clientId: clientB.id,
          officeServiceId: itemA.id,
          receivedDate: isoDateDaysFromToday(0),
        });
      expect(crossClient.status).toBe(404);

      // Office A cannot link Office B catalogue entry -> 404
      const crossCat = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          clientId: clientA.id,
          officeServiceId: itemB.id,
          receivedDate: isoDateDaysFromToday(0),
        });
      expect(crossCat.status).toBe(404);

      // Office A cannot assign Office B accountant -> 404
      const crossAssignee = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          clientId: clientA.id,
          officeServiceId: itemA.id,
          receivedDate: isoDateDaysFromToday(0),
          assignedToId: officeB.accountantId,
        });
      expect(crossAssignee.status).toBe(404);

      // Create valid service in Office B
      const bServiceRes = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${officeB.ownerToken}`)
        .send({
          clientId: clientB.id,
          officeServiceId: itemB.id,
          receivedDate: isoDateDaysFromToday(0),
        });
      expect(bServiceRes.status).toBe(201);
      const bServiceId = bServiceRes.body.data.service.id as string;

      // Office A cannot read/update/change status of Office B service or catalogue -> 404
      const crossReads = await Promise.all([
        request(app)
          .get(`/api/v1/services/${bServiceId}`)
          .set('Authorization', `Bearer ${officeA.ownerToken}`),
        request(app)
          .patch(`/api/v1/services/${bServiceId}`)
          .set('Authorization', `Bearer ${officeA.ownerToken}`)
          .send({ notes: 'Hacked' }),
        request(app)
          .patch(`/api/v1/services/${bServiceId}/status`)
          .set('Authorization', `Bearer ${officeA.ownerToken}`)
          .send({ filingStatus: 'CANCELLED' }),
        request(app)
          .get(`/api/v1/services/catalogue/${itemB.id}`)
          .set('Authorization', `Bearer ${officeA.ownerToken}`),
        request(app)
          .patch(`/api/v1/services/catalogue/${itemB.id}`)
          .set('Authorization', `Bearer ${officeA.ownerToken}`)
          .send({ serviceName: 'Tampered' }),
      ]);
      for (const res of crossReads) {
        expect(res.status).toBe(404);
      }
    });
  });
});
