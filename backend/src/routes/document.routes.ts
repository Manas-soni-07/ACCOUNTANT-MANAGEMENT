import { Router } from 'express';
import multer from 'multer';
import { env } from '../config/env';
import {
  applyChecklistTemplateHandler,
  archiveDocumentHandler,
  createDocumentRequestHandler,
  downloadDocumentHandler,
  getChecklistClientsOverviewHandler,
  getClientChecklistHandler,
  getClientDocumentsHandler,
  getDocumentByIdHandler,
  getDocumentRequestByIdHandler,
  getDocumentStatsHandler,
  getExpiringDocumentsHandler,
  listChecklistTemplatesHandler,
  listDocumentRequestsHandler,
  listDocumentsHandler,
  updateDocumentMetadataHandler,
  updateDocumentRequestHandler,
  updateDocumentRequestStatusHandler,
  uploadDocumentHandler,
} from '../controllers/document.controller';
import { RoleCode } from '../generated/prisma';
import { authenticate, requireRole } from '../middleware/auth';
import { requireFeature } from '../middleware/requireFeature';
import { validate } from '../middleware/validate';
import {
  applyChecklistTemplateSchema,
  checklistClientsQuerySchema,
  createDocumentRequestSchema,
  documentClientIdParamSchema,
  documentIdParamSchema,
  downloadDocumentQuerySchema,
  expiringDocumentsQuerySchema,
  listDocumentRequestsQuerySchema,
  listDocumentsQuerySchema,
  updateDocumentMetadataSchema,
  updateDocumentRequestSchema,
  updateDocumentRequestStatusSchema,
  uploadDocumentMetadataSchema,
} from '../validators/document.validator';

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_DOCUMENT_SIZE_BYTES,
    files: 1,
  },
});

const router = Router();

// All Document endpoints require authenticated OWNER or ACCOUNTANT (STAFF receives 403)
router.use(authenticate, requireRole(RoleCode.OWNER, RoleCode.ACCOUNTANT));

// Static / dashboard / request routes BEFORE /:id
router.get('/stats', getDocumentStatsHandler);
router.get(
  '/expiring',
  requireFeature('documentUploads', 'Document file uploads and storage'),
  validate({ query: expiringDocumentsQuerySchema }),
  getExpiringDocumentsHandler
);
router.get(
  '/clients/:clientId',
  requireFeature('documentUploads', 'Document file uploads and storage'),
  validate({
    params: documentClientIdParamSchema,
    query: listDocumentsQuerySchema.partial(),
  }),
  getClientDocumentsHandler
);

// Document Requirement Checklist (enabled in private office mode; no file uploads required)
router.get('/checklist/templates', listChecklistTemplatesHandler);
router.get(
  '/checklist/clients',
  validate({ query: checklistClientsQuerySchema }),
  getChecklistClientsOverviewHandler
);
router.get(
  '/checklist/clients/:clientId',
  validate({ params: documentClientIdParamSchema }),
  getClientChecklistHandler
);
router.post(
  '/checklist/apply-template',
  validate({ body: applyChecklistTemplateSchema }),
  applyChecklistTemplateHandler
);

// Document Requests
router.post(
  '/requests',
  validate({ body: createDocumentRequestSchema }),
  createDocumentRequestHandler
);
router.get(
  '/requests',
  validate({ query: listDocumentRequestsQuerySchema }),
  listDocumentRequestsHandler
);
router.get(
  '/requests/:id',
  validate({ params: documentIdParamSchema }),
  getDocumentRequestByIdHandler
);
router.patch(
  '/requests/:id',
  validate({
    params: documentIdParamSchema,
    body: updateDocumentRequestSchema,
  }),
  updateDocumentRequestHandler
);
router.patch(
  '/requests/:id/status',
  validate({
    params: documentIdParamSchema,
    body: updateDocumentRequestStatusSchema,
  }),
  updateDocumentRequestStatusHandler
);

// Upload & Document CRUD (reversible feature flag: disabled by default in private office mode)
router.post(
  '/upload',
  requireFeature('documentUploads', 'Document file uploads and storage'),
  uploadMiddleware.single('file'),
  validate({ body: uploadDocumentMetadataSchema }),
  uploadDocumentHandler
);
router.get(
  '/',
  requireFeature('documentUploads', 'Document file uploads and storage'),
  validate({ query: listDocumentsQuerySchema }),
  listDocumentsHandler
);
router.get(
  '/:id/download',
  requireFeature('documentUploads', 'Document file uploads and storage'),
  validate({
    params: documentIdParamSchema,
    query: downloadDocumentQuerySchema,
  }),
  downloadDocumentHandler
);
router.get(
  '/:id',
  requireFeature('documentUploads', 'Document file uploads and storage'),
  validate({ params: documentIdParamSchema }),
  getDocumentByIdHandler
);
router.patch(
  '/:id',
  requireFeature('documentUploads', 'Document file uploads and storage'),
  validate({
    params: documentIdParamSchema,
    body: updateDocumentMetadataSchema,
  }),
  updateDocumentMetadataHandler
);
router.patch(
  '/:id/archive',
  requireFeature('documentUploads', 'Document file uploads and storage'),
  validate({ params: documentIdParamSchema }),
  archiveDocumentHandler
);

export default router;
