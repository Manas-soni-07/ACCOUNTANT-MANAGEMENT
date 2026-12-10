import { Router } from 'express';
import { RoleCode } from '../generated/prisma';
import {
  createUserHandler,
  listUsersHandler,
  updateUserStatusHandler,
} from '../controllers/user.controller';
import { authenticate, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import {
  createUserSchema,
  listUsersQuerySchema,
  updateUserStatusSchema,
  userIdParamSchema,
} from '../validators/user.validator';

const router = Router();

// All user administration endpoints require authenticated OWNER
router.use(authenticate, requireRole(RoleCode.OWNER));

router.post('/', validate({ body: createUserSchema }), createUserHandler);
router.get('/', validate({ query: listUsersQuerySchema }), listUsersHandler);
router.patch(
  '/:id/status',
  validate({ params: userIdParamSchema, body: updateUserStatusSchema }),
  updateUserStatusHandler
);

export default router;
