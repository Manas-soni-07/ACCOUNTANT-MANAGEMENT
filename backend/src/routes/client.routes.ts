import { Router } from 'express';
import { RoleCode } from '../generated/prisma';
import {
  createClientHandler,
  getClientByIdHandler,
  getClientStatsHandler,
  listClientsHandler,
  updateClientHandler,
  updateClientStatusHandler,
} from '../controllers/client.controller';
import { authenticate, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import {
  clientIdParamSchema,
  createClientSchema,
  listClientsQuerySchema,
  updateClientSchema,
  updateClientStatusSchema,
} from '../validators/client.validator';

const router = Router();

// All client management endpoints require authenticated OWNER or ACCOUNTANT
router.use(authenticate, requireRole(RoleCode.OWNER, RoleCode.ACCOUNTANT));

router.post('/', validate({ body: createClientSchema }), createClientHandler);
router.get(
  '/',
  validate({ query: listClientsQuerySchema }),
  listClientsHandler
);
router.get('/stats', getClientStatsHandler);
router.get(
  '/:id',
  validate({ params: clientIdParamSchema }),
  getClientByIdHandler
);
router.patch(
  '/:id',
  validate({ params: clientIdParamSchema, body: updateClientSchema }),
  updateClientHandler
);
router.patch(
  '/:id/status',
  validate({ params: clientIdParamSchema, body: updateClientStatusSchema }),
  updateClientStatusHandler
);

export default router;
