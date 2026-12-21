import { Router } from 'express';
import {
  createReminderHandler,
  getDerivedDeadlinesHandler,
  getOverdueRemindersHandler,
  getReminderByIdHandler,
  getReminderStatsHandler,
  getUpcomingRemindersHandler,
  listReminderAssigneesHandler,
  listRemindersHandler,
  updateReminderHandler,
  updateReminderStatusHandler,
} from '../controllers/reminder.controller';
import { RoleCode } from '../generated/prisma';
import { authenticate, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import {
  createReminderSchema,
  listRemindersQuerySchema,
  overdueRemindersQuerySchema,
  reminderIdParamSchema,
  upcomingRemindersQuerySchema,
  updateReminderSchema,
  updateReminderStatusSchema,
} from '../validators/reminder.validator';

const router = Router();

// All Reminder endpoints require authenticated OWNER or ACCOUNTANT (STAFF receives 403)
router.use(authenticate, requireRole(RoleCode.OWNER, RoleCode.ACCOUNTANT));

// Static / dashboard routes BEFORE /:id
router.get('/assignees', listReminderAssigneesHandler);
router.get('/stats', getReminderStatsHandler);
router.get(
  '/upcoming',
  validate({ query: upcomingRemindersQuerySchema }),
  getUpcomingRemindersHandler
);
router.get(
  '/overdue',
  validate({ query: overdueRemindersQuerySchema }),
  getOverdueRemindersHandler
);
router.get(
  '/deadlines',
  validate({ query: upcomingRemindersQuerySchema }),
  getDerivedDeadlinesHandler
);

// Reminder CRUD & Status
router.post(
  '/',
  validate({ body: createReminderSchema }),
  createReminderHandler
);
router.get(
  '/',
  validate({ query: listRemindersQuerySchema }),
  listRemindersHandler
);
router.get(
  '/:id',
  validate({ params: reminderIdParamSchema }),
  getReminderByIdHandler
);
router.patch(
  '/:id',
  validate({ params: reminderIdParamSchema, body: updateReminderSchema }),
  updateReminderHandler
);
router.patch(
  '/:id/status',
  validate({ params: reminderIdParamSchema, body: updateReminderStatusSchema }),
  updateReminderStatusHandler
);

export default router;
