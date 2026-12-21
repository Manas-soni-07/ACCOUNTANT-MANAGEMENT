import { Router } from 'express';
import { RoleCode } from '../generated/prisma';
import {
  getAttendanceByStaffIdHandler,
  getAttendanceStatsHandler,
  getMonthlyAttendanceHandler,
  getTodayAttendanceHandler,
  listAttendanceHandler,
  markAttendanceHandler,
  updateAttendanceHandler,
} from '../controllers/attendance.controller';
import { authenticate, requireRole } from '../middleware/auth';
import { requireFeature } from '../middleware/requireFeature';
import { validate } from '../middleware/validate';
import {
  attendanceIdParamSchema,
  attendanceStaffIdParamSchema,
  listAttendanceQuerySchema,
  markAttendanceSchema,
  monthlyAttendanceQuerySchema,
  staffAttendanceMonthQuerySchema,
  todayAttendanceQuerySchema,
  updateAttendanceSchema,
} from '../validators/attendance.validator';

const router = Router();

// All staff attendance endpoints are disabled unless FEATURE_STAFF_ATTENDANCE=true
router.use(requireFeature('staffAttendance', 'Staff attendance'));

router.use(authenticate);

// OWNER-only daily marking & editing
router.post(
  '/',
  requireRole(RoleCode.OWNER),
  validate({ body: markAttendanceSchema }),
  markAttendanceHandler
);
router.patch(
  '/:id',
  requireRole(RoleCode.OWNER),
  validate({ params: attendanceIdParamSchema, body: updateAttendanceSchema }),
  updateAttendanceHandler
);

// OWNER dashboard routes
router.get(
  '/today',
  requireRole(RoleCode.OWNER),
  validate({ query: todayAttendanceQuerySchema }),
  getTodayAttendanceHandler
);
router.get(
  '/stats',
  requireRole(RoleCode.OWNER),
  getAttendanceStatsHandler
);

// OWNER (all office) & STAFF (self-only enforced in service)
router.get(
  '/monthly',
  validate({ query: monthlyAttendanceQuerySchema }),
  getMonthlyAttendanceHandler
);
router.get(
  '/staff/:staffId',
  validate({
    params: attendanceStaffIdParamSchema,
    query: staffAttendanceMonthQuerySchema,
  }),
  getAttendanceByStaffIdHandler
);
router.get(
  '/',
  validate({ query: listAttendanceQuerySchema }),
  listAttendanceHandler
);

export default router;
