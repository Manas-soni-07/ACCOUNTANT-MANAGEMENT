import { NextFunction, Request, Response, Router } from 'express';
import { RoleCode } from '../generated/prisma';
import {
  getActivityReportHandler,
  getAttendanceReportHandler,
  getClientsReportHandler,
  getDocumentsReportHandler,
  getGSTReportHandler,
  getIncomeTaxReportHandler,
  getOutstandingReportHandler,
  getOverviewReportHandler,
  getPaymentsReportHandler,
  getRemindersReportHandler,
  getServicesReportHandler,
  getStaffWorkloadReportHandler,
} from '../controllers/report.controller';
import { authenticate, requireRole } from '../middleware/auth';
import { requireFeature } from '../middleware/requireFeature';
import { validate } from '../middleware/validate';
import {
  activityReportQuerySchema,
  attendanceReportQuerySchema,
  clientReportQuerySchema,
  documentsReportQuerySchema,
  gstReportQuerySchema,
  itrReportQuerySchema,
  outstandingReportQuerySchema,
  overviewReportQuerySchema,
  paymentsReportQuerySchema,
  remindersReportQuerySchema,
  servicesReportQuerySchema,
  staffWorkloadReportQuerySchema,
} from '../validators/report.validator';

const router = Router();

// STAFF cannot access any office report (always 403)
router.use(authenticate, requireRole(RoleCode.OWNER, RoleCode.ACCOUNTANT));

function forceCsvFormat(_req: Request, res: Response, next: NextFunction): void {
  res.locals.forceCsvExport = true;
  next();
}

// 10 work & financial reports (OWNER + ACCOUNTANT)
router.get('/overview', validate({ query: overviewReportQuerySchema }), getOverviewReportHandler);
router.get('/overview/export', forceCsvFormat, validate({ query: overviewReportQuerySchema }), getOverviewReportHandler);

router.get('/clients', validate({ query: clientReportQuerySchema }), getClientsReportHandler);
router.get('/clients/export', forceCsvFormat, validate({ query: clientReportQuerySchema }), getClientsReportHandler);

router.get('/gst', validate({ query: gstReportQuerySchema }), getGSTReportHandler);
router.get('/gst/export', forceCsvFormat, validate({ query: gstReportQuerySchema }), getGSTReportHandler);

router.get('/income-tax', validate({ query: itrReportQuerySchema }), getIncomeTaxReportHandler);
router.get('/income-tax/export', forceCsvFormat, validate({ query: itrReportQuerySchema }), getIncomeTaxReportHandler);

router.get('/services', validate({ query: servicesReportQuerySchema }), getServicesReportHandler);
router.get('/services/export', forceCsvFormat, validate({ query: servicesReportQuerySchema }), getServicesReportHandler);

router.get('/payments', validate({ query: paymentsReportQuerySchema }), getPaymentsReportHandler);
router.get('/payments/export', forceCsvFormat, validate({ query: paymentsReportQuerySchema }), getPaymentsReportHandler);

router.get('/outstanding', validate({ query: outstandingReportQuerySchema }), getOutstandingReportHandler);
router.get('/outstanding/export', forceCsvFormat, validate({ query: outstandingReportQuerySchema }), getOutstandingReportHandler);

router.get('/documents', validate({ query: documentsReportQuerySchema }), getDocumentsReportHandler);
router.get('/documents/export', forceCsvFormat, validate({ query: documentsReportQuerySchema }), getDocumentsReportHandler);

router.get('/reminders', validate({ query: remindersReportQuerySchema }), getRemindersReportHandler);
router.get('/reminders/export', forceCsvFormat, validate({ query: remindersReportQuerySchema }), getRemindersReportHandler);

router.get(
  '/staff-workload',
  requireFeature('staffWorkloadReports', 'Staff workload reports'),
  validate({ query: staffWorkloadReportQuerySchema }),
  getStaffWorkloadReportHandler
);
router.get(
  '/staff-workload/export',
  requireFeature('staffWorkloadReports', 'Staff workload reports'),
  forceCsvFormat,
  validate({ query: staffWorkloadReportQuerySchema }),
  getStaffWorkloadReportHandler
);

// HR Attendance & Office Audit Activity reports (OWNER ONLY)
router.get(
  '/attendance',
  requireFeature('staffAttendance', 'Staff attendance'),
  requireFeature('advancedReports', 'Advanced reports'),
  requireRole(RoleCode.OWNER),
  validate({ query: attendanceReportQuerySchema }),
  getAttendanceReportHandler
);
router.get(
  '/attendance/export',
  requireFeature('staffAttendance', 'Staff attendance'),
  requireFeature('advancedReports', 'Advanced reports'),
  requireRole(RoleCode.OWNER),
  forceCsvFormat,
  validate({ query: attendanceReportQuerySchema }),
  getAttendanceReportHandler
);

router.get(
  '/activity',
  requireFeature('advancedReports', 'Advanced reports'),
  requireRole(RoleCode.OWNER),
  validate({ query: activityReportQuerySchema }),
  getActivityReportHandler
);
router.get(
  '/activity/export',
  requireFeature('advancedReports', 'Advanced reports'),
  requireRole(RoleCode.OWNER),
  forceCsvFormat,
  validate({ query: activityReportQuerySchema }),
  getActivityReportHandler
);

export default router;
