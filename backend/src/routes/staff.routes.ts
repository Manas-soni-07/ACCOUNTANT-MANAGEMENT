import { Router } from 'express';
import { RoleCode } from '../generated/prisma';
import {
  createStaffHandler,
  createWorkAssignmentHandler,
  getOwnStaffPortalHandler,
  getStaffAssignmentsHandler,
  getStaffAttendanceHandler,
  getStaffByIdHandler,
  getStaffWorkloadHandler,
  listStaffHandler,
  listWorkAssignmentsHandler,
  reassignWorkAssignmentHandler,
  updateStaffHandler,
  updateStaffStatusHandler,
  updateWorkAssignmentStatusHandler,
} from '../controllers/staff.controller';
import { authenticate, requireRole } from '../middleware/auth';
import { requireFeature } from '../middleware/requireFeature';
import { validate } from '../middleware/validate';
import {
  assignmentIdParamSchema,
  createStaffSchema,
  createWorkAssignmentSchema,
  listStaffQuerySchema,
  listWorkAssignmentsQuerySchema,
  reassignWorkAssignmentSchema,
  staffAttendanceQuerySchema,
  staffIdParamSchema,
  updateStaffSchema,
  updateStaffStatusSchema,
  updateWorkAssignmentStatusSchema,
} from '../validators/staff.validator';

const router = Router();

router.use(authenticate);

// Self-service portal summary (authenticated user: STAFF, ACCOUNTANT, OWNER)
router.get(
  '/me',
  requireFeature('staffManagement', 'Staff management'),
  getOwnStaffPortalHandler
);

// Work assignments endpoints (before /:id to prevent route shadowing)
router.get(
  '/assignments',
  requireFeature('staffAssignments', 'Staff assignments'),
  validate({ query: listWorkAssignmentsQuerySchema }),
  listWorkAssignmentsHandler
);
router.post(
  '/assignments',
  requireFeature('staffAssignments', 'Staff assignments'),
  requireRole(RoleCode.OWNER, RoleCode.ACCOUNTANT),
  validate({ body: createWorkAssignmentSchema }),
  createWorkAssignmentHandler
);
router.patch(
  '/assignments/:assignmentId/reassign',
  requireFeature('staffAssignments', 'Staff assignments'),
  requireRole(RoleCode.OWNER, RoleCode.ACCOUNTANT),
  validate({ params: assignmentIdParamSchema, body: reassignWorkAssignmentSchema }),
  reassignWorkAssignmentHandler
);
router.patch(
  '/assignments/:assignmentId/status',
  requireFeature('staffAssignments', 'Staff assignments'),
  validate({
    params: assignmentIdParamSchema,
    body: updateWorkAssignmentStatusSchema,
  }),
  updateWorkAssignmentStatusHandler
);

// Staff CRUD (collection routes)
router.get(
  '/',
  requireFeature('staffManagement', 'Staff management'),
  requireRole(RoleCode.OWNER, RoleCode.ACCOUNTANT),
  validate({ query: listStaffQuerySchema }),
  listStaffHandler
);
router.post(
  '/',
  requireFeature('staffManagement', 'Staff management'),
  requireRole(RoleCode.OWNER),
  validate({ body: createStaffSchema }),
  createStaffHandler
);

// Staff item routes (service enforces OWNER / ACCOUNTANT / self STAFF checks)
router.get(
  '/:id',
  requireFeature('staffManagement', 'Staff management'),
  validate({ params: staffIdParamSchema }),
  getStaffByIdHandler
);
router.patch(
  '/:id',
  requireFeature('staffManagement', 'Staff management'),
  requireRole(RoleCode.OWNER),
  validate({ params: staffIdParamSchema, body: updateStaffSchema }),
  updateStaffHandler
);
router.patch(
  '/:id/status',
  requireFeature('staffManagement', 'Staff management'),
  requireRole(RoleCode.OWNER),
  validate({ params: staffIdParamSchema, body: updateStaffStatusSchema }),
  updateStaffStatusHandler
);
router.get(
  '/:id/workload',
  requireFeature('staffWorkloadReports', 'Staff workload reports'),
  validate({ params: staffIdParamSchema }),
  getStaffWorkloadHandler
);
router.get(
  '/:id/assignments',
  requireFeature('staffAssignments', 'Staff assignments'),
  validate({ params: staffIdParamSchema, query: listWorkAssignmentsQuerySchema }),
  getStaffAssignmentsHandler
);
router.get(
  '/:id/attendance',
  requireFeature('staffAttendance', 'Staff attendance'),
  validate({ params: staffIdParamSchema, query: staffAttendanceQuerySchema }),
  getStaffAttendanceHandler
);

export default router;
