import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '../../src/utils/errors';
import { enableAllFeaturesForLegacyTest } from '../helpers/featureFlags';
import { createInMemoryPrisma } from '../helpers/inMemoryPrisma';

const mockPrisma = createInMemoryPrisma();
const mockStorageMap = new Map<string, { buffer: Buffer; mimeType: string }>();

const mockStorageAdapter = {
  provider: 'local' as const,
  putObject: vi.fn(
    async (input: { storageKey: string; buffer: Buffer; mimeType: string }) => {
      mockStorageMap.set(input.storageKey, {
        buffer: Buffer.from(input.buffer),
        mimeType: input.mimeType,
      });
    }
  ),
  getObjectBuffer: vi.fn(async (storageKey: string) => {
    const found = mockStorageMap.get(storageKey);
    if (!found) {
      throw new NotFoundError('Document file not found in private storage');
    }
    return found.buffer;
  }),
  deleteObject: vi.fn(async (storageKey: string) => {
    mockStorageMap.delete(storageKey);
  }),
};

vi.mock('../../src/config/prisma', () => ({
  prisma: mockPrisma,
  checkDatabaseHealth: async () => true,
  disconnectDatabase: async () => {},
}));

vi.mock('../../src/storage/storageAdapter', async () => {
  const actual = await vi.importActual<
    typeof import('../../src/storage/storageAdapter')
  >('../../src/storage/storageAdapter');
  return {
    ...actual,
    getStorageAdapter: () => mockStorageAdapter,
  };
});

let createApp: typeof import('../../src/app').createApp;

const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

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
  mockStorageMap.clear();
  vi.clearAllMocks();
});

async function setupOffice(app: ReturnType<typeof createApp>, slug: string) {
  const regRes = await request(app)
    .post('/api/v1/auth/register-office')
    .send({
      officeName: `${slug} Advisory`,
      officeEmail: `office-${slug}@docs.test`,
      ownerName: `${slug} Owner`,
      ownerEmail: `owner-${slug}@docs.test`,
      password: 'StrongPass1',
    });

  const ownerToken = regRes.body.data.tokens.accessToken as string;
  const officeId = regRes.body.data.office.id as string;

  await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      fullName: `${slug} Accountant`,
      email: `acc-${slug}@docs.test`,
      password: 'UserPass1',
      role: 'ACCOUNTANT',
    });
  await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      fullName: `${slug} Staff`,
      email: `staff-${slug}@docs.test`,
      password: 'UserPass1',
      role: 'STAFF',
    });

  const accLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `acc-${slug}@docs.test`, password: 'UserPass1' });
  const staffLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `staff-${slug}@docs.test`, password: 'UserPass1' });

  return {
    officeId,
    ownerToken,
    accountantToken: accLogin.body.data.tokens.accessToken as string,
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
    .send({ name, mobile: '9876543210', clientType: 'BUSINESS' });
  expect(res.status).toBe(201);
  return res.body.data.client;
}

describe('AccountPro Phase 7 API - Client Documents & Requests Management', () => {
  it('blocks unauthenticated (401) and STAFF (403) across document and request endpoints', async () => {
    const app = createApp();
    const office = await setupOffice(app, 'rbac');

    const unauth = await Promise.all([
      request(app).get('/api/v1/documents'),
      request(app).get('/api/v1/documents/stats'),
      request(app).get('/api/v1/documents/doc_1/download'),
      request(app).get('/api/v1/documents/requests'),
    ]);
    for (const r of unauth) expect(r.status).toBe(401);

    const staff = await Promise.all([
      request(app)
        .get('/api/v1/documents')
        .set('Authorization', `Bearer ${office.staffToken}`),
      request(app)
        .get('/api/v1/documents/stats')
        .set('Authorization', `Bearer ${office.staffToken}`),
      request(app)
        .get('/api/v1/documents/doc_1/download')
        .set('Authorization', `Bearer ${office.staffToken}`),
      request(app)
        .post('/api/v1/documents/requests')
        .set('Authorization', `Bearer ${office.staffToken}`)
        .send({}),
    ]);
    for (const r of staff) expect(r.status).toBe(403);
  });

  it('uploads valid PDF and PNG, rejects invalid extension/MIME/oversized/metadata, updates, downloads & archives', async () => {
    const app = createApp();
    const office = await setupOffice(app, 'docs');
    const client = await createClient(app, office.ownerToken, 'Apollo Enterprises');

    // Reject unsupported extension
    const badExt = await request(app)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${office.accountantToken}`)
      .field('clientId', client.id)
      .field('documentName', 'Bad Script')
      .field('category', 'OTHER')
      .attach('file', Buffer.from('MZ\x90\x00\x03'), {
        filename: 'script.exe',
        contentType: 'application/octet-stream',
      });
    expect(badExt.status).toBe(400);

    // Reject MIME/content mismatch
    const mismatch = await request(app)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${office.accountantToken}`)
      .field('clientId', client.id)
      .field('documentName', 'Fake PDF')
      .field('category', 'PAN_CARD')
      .attach('file', Buffer.from('<html>not pdf</html>'), {
        filename: 'pan.pdf',
        contentType: 'application/pdf',
      });
    expect(mismatch.status).toBe(400);

    // Reject oversized file (>10MB)
    const oversizedBuf = Buffer.alloc(10 * 1024 * 1024 + 1024, 0x25);
    const oversized = await request(app)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${office.accountantToken}`)
      .field('clientId', client.id)
      .field('documentName', 'Too Large')
      .field('category', 'BANK_STATEMENT')
      .attach('file', oversizedBuf, {
        filename: 'large.pdf',
        contentType: 'application/pdf',
      });
    expect(oversized.status).toBe(400);

    // Reject invalid metadata (expiryDate < issueDate)
    const badMeta = await request(app)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${office.accountantToken}`)
      .field('clientId', client.id)
      .field('documentName', 'Bad Dates')
      .field('category', 'GST_CERTIFICATE')
      .field('issueDate', '2026-12-20')
      .field('expiryDate', '2026-12-01')
      .attach('file', VALID_PDF, {
        filename: 'gst.pdf',
        contentType: 'application/pdf',
      });
    expect(badMeta.status).toBe(400);

    // Upload valid PDF with expiry date
    const soonDate = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const pdfUp = await request(app)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${office.accountantToken}`)
      .field('clientId', client.id)
      .field('documentName', 'GST Registration Certificate')
      .field('category', 'GST_CERTIFICATE')
      .field('financialYear', '2025-26')
      .field('issueDate', '2026-01-01')
      .field('expiryDate', soonDate)
      .attach('file', VALID_PDF, {
        filename: 'gst-cert.pdf',
        contentType: 'application/pdf',
      });
    expect(pdfUp.status).toBe(201);
    const docId = pdfUp.body.data.document.id as string;
    expect(pdfUp.body.data.document.storageKey).toBeUndefined();
    expect(pdfUp.body.data.document.isExpiringSoon).toBe(true);
    expect(mockStorageMap.size).toBe(1);

    // Upload valid PNG
    const pngUp = await request(app)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${office.ownerToken}`)
      .field('clientId', client.id)
      .field('documentName', 'Proprietor PAN Photo')
      .field('category', 'PAN_CARD')
      .attach('file', VALID_PNG, {
        filename: 'pan.png',
        contentType: 'image/png',
      });
    expect(pngUp.status).toBe(201);

    // Filter by category and FY
    const filtered = await request(app)
      .get('/api/v1/documents?category=GST_CERTIFICATE&financialYear=2025-26')
      .set('Authorization', `Bearer ${office.ownerToken}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.documents).toHaveLength(1);

    // Expiring documents endpoint
    const expiring = await request(app)
      .get('/api/v1/documents/expiring?days=30')
      .set('Authorization', `Bearer ${office.ownerToken}`);
    expect(expiring.status).toBe(200);
    expect(expiring.body.data.documents).toHaveLength(1);

    // Update metadata
    const updateRes = await request(app)
      .patch(`/api/v1/documents/${docId}`)
      .set('Authorization', `Bearer ${office.ownerToken}`)
      .send({
        documentName: 'Updated GST Certificate',
        description: 'Verified copy',
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.document.documentName).toBe('Updated GST Certificate');

    // Authorized download
    const dlRes = await request(app)
      .get(`/api/v1/documents/${docId}/download?mode=preview`)
      .set('Authorization', `Bearer ${office.accountantToken}`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['x-content-type-options']).toBe('nosniff');
    expect(dlRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.compare(dlRes.body, VALID_PDF)).toBe(0);

    // Archive document & prevent duplicate archive
    const archRes = await request(app)
      .patch(`/api/v1/documents/${docId}/archive`)
      .set('Authorization', `Bearer ${office.ownerToken}`);
    expect(archRes.status).toBe(200);
    expect(archRes.body.data.document.status).toBe('ARCHIVED');

    const dupArch = await request(app)
      .patch(`/api/v1/documents/${docId}/archive`)
      .set('Authorization', `Bearer ${office.ownerToken}`);
    expect(dupArch.status).toBe(409);

    // AuditLog entries recorded
    const actions = mockPrisma._state.auditLogs.map((a) => a.action);
    expect(actions).toContain('DOCUMENT_UPLOADED');
    expect(actions).toContain('DOCUMENT_DOWNLOADED');
    expect(actions).toContain('DOCUMENT_METADATA_UPDATED');
    expect(actions).toContain('DOCUMENT_ARCHIVED');
  });

  it('handles document requests workflow and cleans up stored file if DB transaction fails', async () => {
    const app = createApp();
    const office = await setupOffice(app, 'reqs');
    const client = await createClient(app, office.ownerToken, 'Kaveri Foods');

    // Create two requests
    const req1 = await request(app)
      .post('/api/v1/documents/requests')
      .set('Authorization', `Bearer ${office.accountantToken}`)
      .send({
        clientId: client.id,
        documentName: 'FY 2025-26 Form 16',
        category: 'FORM_16',
        dueDate: '2026-12-25',
      });
    expect(req1.status).toBe(201);
    const req1Id = req1.body.data.request.id as string;

    const req2 = await request(app)
      .post('/api/v1/documents/requests')
      .set('Authorization', `Bearer ${office.ownerToken}`)
      .send({
        clientId: client.id,
        documentName: 'Old Bank Statement',
        category: 'BANK_STATEMENT',
      });
    expect(req2.status).toBe(201);
    const req2Id = req2.body.data.request.id as string;

    // Fulfill req1 by uploading with documentRequestId
    const fulfillUp = await request(app)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${office.accountantToken}`)
      .field('clientId', client.id)
      .field('documentName', 'Form 16 Signed')
      .field('category', 'FORM_16')
      .field('documentRequestId', req1Id)
      .attach('file', VALID_PDF, {
        filename: 'form16.pdf',
        contentType: 'application/pdf',
      });
    expect(fulfillUp.status).toBe(201);
    const uploadedDocId = fulfillUp.body.data.document.id as string;

    const req1Check = await request(app)
      .get(`/api/v1/documents/requests/${req1Id}`)
      .set('Authorization', `Bearer ${office.ownerToken}`);
    expect(req1Check.status).toBe(200);
    expect(req1Check.body.data.request.status).toBe('RECEIVED');
    expect(req1Check.body.data.request.receivedDocumentId).toBe(uploadedDocId);

    // Cancel req2
    const cancelRes = await request(app)
      .patch(`/api/v1/documents/requests/${req2Id}/status`)
      .set('Authorization', `Bearer ${office.ownerToken}`)
      .send({ status: 'CANCELLED', description: 'No longer needed' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.request.status).toBe('CANCELLED');

    // Simulate DB failure after storage putObject -> deleteObject must clean up
    const origCreate = mockPrisma.clientDocument.create;
    mockPrisma.clientDocument.create = async () => {
      throw new Error('Simulated DB write failure');
    };
    const beforeSize = mockStorageMap.size;
    const failedUp = await request(app)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${office.ownerToken}`)
      .field('clientId', client.id)
      .field('documentName', 'Rollback Test')
      .field('category', 'OTHER')
      .attach('file', VALID_PDF, {
        filename: 'rollback.pdf',
        contentType: 'application/pdf',
      });
    mockPrisma.clientDocument.create = origCreate;

    expect(failedUp.status).toBe(500);
    expect(mockStorageAdapter.deleteObject).toHaveBeenCalledTimes(1);
    expect(mockStorageMap.size).toBe(beforeSize);
  });

  it('prevents cross-office document upload, download, metadata update, archive, and request access (404)', async () => {
    const app = createApp();
    const officeA = await setupOffice(app, 'alpha');
    const officeB = await setupOffice(app, 'beta');

    const clientB = await createClient(app, officeB.ownerToken, 'Beta Client');
    const bUp = await request(app)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${officeB.ownerToken}`)
      .field('clientId', clientB.id)
      .field('documentName', 'Beta Confidential PAN')
      .field('category', 'PAN_CARD')
      .attach('file', VALID_PDF, {
        filename: 'beta-pan.pdf',
        contentType: 'application/pdf',
      });
    expect(bUp.status).toBe(201);
    const bDocId = bUp.body.data.document.id as string;

    const bReq = await request(app)
      .post('/api/v1/documents/requests')
      .set('Authorization', `Bearer ${officeB.ownerToken}`)
      .send({
        clientId: clientB.id,
        documentName: 'Beta Aadhaar',
        category: 'AADHAAR',
      });
    const bReqId = bReq.body.data.request.id as string;

    // Office A cannot upload for Office B client -> 404
    const crossUp = await request(app)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .field('clientId', clientB.id)
      .field('documentName', 'Cross Upload')
      .field('category', 'OTHER')
      .attach('file', VALID_PDF, {
        filename: 'cross.pdf',
        contentType: 'application/pdf',
      });
    expect(crossUp.status).toBe(404);

    // Office A cannot download, read, edit, archive Office B document or access Office B request -> 404
    const crossCalls = await Promise.all([
      request(app)
        .get(`/api/v1/documents/${bDocId}`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`),
      request(app)
        .get(`/api/v1/documents/${bDocId}/download`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`),
      request(app)
        .patch(`/api/v1/documents/${bDocId}`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({ documentName: 'Hacked' }),
      request(app)
        .patch(`/api/v1/documents/${bDocId}/archive`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`),
      request(app)
        .get(`/api/v1/documents/clients/${clientB.id}`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`),
      request(app)
        .get(`/api/v1/documents/requests/${bReqId}`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`),
    ]);

    for (const res of crossCalls) {
      expect(res.status).toBe(404);
    }
  });
});
