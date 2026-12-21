import { z } from 'zod';
import {
  AttendanceStatus,
  ClientServiceStatus,
  ClientStatus,
  ClientType,
  DocumentCategory,
  DocumentStatus,
  GSTFilingStatus,
  GSTReturnType,
  ITRFilingStatus,
  ITRReturnType,
  PaymentMethod,
  PaymentStatus,
  ReminderPriority,
  ReminderStatus,
  ReminderType,
  ServiceCategory,
} from '../generated/prisma';
import { parseStrictCalendarDate } from './staff.validator';

export const REPORT_TYPES = [
  'overview',
  'clients',
  'gst',
  'income-tax',
  'services',
  'payments',
  'outstanding',
  'documents',
  'reminders',
  'staff-workload',
  'attendance',
  'activity',
] as const;

export type ReportType = (typeof REPORT_TYPES)[number];

const dateParamSchema = z.string().trim().transform((val, ctx) => {
  const parsed = parseStrictCalendarDate(val);
  if (!parsed) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Invalid calendar date',
    });
    return z.NEVER;
  }
  return { raw: val, date: parsed };
});

const dateKeyStringSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')
  .superRefine((val, ctx) => {
    if (!parseStrictCalendarDate(val)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid calendar date',
      });
    }
  });

const financialYearSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}$/, 'Financial year must be in YYYY-YY format');

const baseReportQueryFields = {
  dateFrom: dateParamSchema.optional(),
  dateTo: dateParamSchema.optional(),
  search: z.string().trim().max(120).optional(),
  format: z.enum(['json', 'csv']).optional().default('json'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

export const reportTypeParamSchema = z
  .object({
    reportType: z.enum(REPORT_TYPES),
  })
  .strict();

export const overviewReportQuerySchema = z
  .object({
    dateFrom: dateParamSchema.optional(),
    dateTo: dateParamSchema.optional(),
    format: z.enum(['json', 'csv']).optional().default('json'),
  })
  .strict();

export const clientReportQuerySchema = z
  .object({
    ...baseReportQueryFields,
    clientType: z.nativeEnum(ClientType).optional(),
    status: z.nativeEnum(ClientStatus).optional(),
  })
  .strict();

export const gstReportQuerySchema = z
  .object({
    ...baseReportQueryFields,
    financialYear: financialYearSchema.optional(),
    taxPeriod: z.string().trim().max(20).optional(),
    returnType: z.nativeEnum(GSTReturnType).optional(),
    filingStatus: z.nativeEnum(GSTFilingStatus).optional(),
    clientId: z.string().trim().max(64).optional(),
    staffId: z.string().trim().max(64).optional(),
  })
  .strict();

export const itrReportQuerySchema = z
  .object({
    ...baseReportQueryFields,
    financialYear: financialYearSchema.optional(),
    assessmentYear: financialYearSchema.optional(),
    returnType: z.nativeEnum(ITRReturnType).optional(),
    filingStatus: z.nativeEnum(ITRFilingStatus).optional(),
    clientId: z.string().trim().max(64).optional(),
    staffId: z.string().trim().max(64).optional(),
  })
  .strict();

export const servicesReportQuerySchema = z
  .object({
    ...baseReportQueryFields,
    category: z.nativeEnum(ServiceCategory).optional(),
    filingStatus: z.nativeEnum(ClientServiceStatus).optional(),
    financialYear: financialYearSchema.optional(),
    clientId: z.string().trim().max(64).optional(),
    staffId: z.string().trim().max(64).optional(),
  })
  .strict();

export const paymentsReportQuerySchema = z
  .object({
    ...baseReportQueryFields,
    clientId: z.string().trim().max(64).optional(),
    paymentMethod: z.nativeEnum(PaymentMethod).optional(),
    status: z.nativeEnum(PaymentStatus).optional(),
  })
  .strict();

export const outstandingReportQuerySchema = z
  .object({
    ...baseReportQueryFields,
    clientId: z.string().trim().max(64).optional(),
    financialYear: financialYearSchema.optional(),
    onlyWithOutstanding: z
      .enum(['true', 'false'])
      .transform((val) => val === 'true')
      .optional()
      .default(true),
  })
  .strict();

export const documentsReportQuerySchema = z
  .object({
    ...baseReportQueryFields,
    category: z.nativeEnum(DocumentCategory).optional(),
    status: z.nativeEnum(DocumentStatus).optional(),
    financialYear: financialYearSchema.optional(),
    clientId: z.string().trim().max(64).optional(),
    expiringDays: z.coerce.number().int().min(1).max(365).default(30),
  })
  .strict();

export const remindersReportQuerySchema = z
  .object({
    ...baseReportQueryFields,
    reminderType: z.nativeEnum(ReminderType).optional(),
    priority: z.nativeEnum(ReminderPriority).optional(),
    status: z.nativeEnum(ReminderStatus).optional(),
    assigneeId: z.string().trim().max(64).optional(),
    clientId: z.string().trim().max(64).optional(),
    upcomingDays: z.coerce.number().int().min(1).max(90).default(7),
  })
  .strict();

export const staffWorkloadReportQuerySchema = z
  .object({
    staffId: z.string().trim().max(64).optional(),
    includeInactive: z
      .enum(['true', 'false'])
      .transform((val) => val === 'true')
      .optional()
      .default(false),
    format: z.enum(['json', 'csv']).optional().default('json'),
  })
  .strict();

export const attendanceReportQuerySchema = z
  .object({
    month: z
      .string()
      .trim()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be in YYYY-MM format')
      .optional(),
    dateFrom: dateKeyStringSchema.optional(),
    dateTo: dateKeyStringSchema.optional(),
    staffId: z.string().trim().max(64).optional(),
    status: z.nativeEnum(AttendanceStatus).optional(),
    format: z.enum(['json', 'csv']).optional().default('json'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const activityReportQuerySchema = z
  .object({
    ...baseReportQueryFields,
    actorUserId: z.string().trim().max(64).optional(),
    action: z.string().trim().max(80).optional(),
  })
  .strict();

export type ParsedDateParam = { raw: string; date: Date };
export type OverviewReportQuery = z.infer<typeof overviewReportQuerySchema>;
export type ClientReportQuery = z.infer<typeof clientReportQuerySchema>;
export type GSTReportQuery = z.infer<typeof gstReportQuerySchema>;
export type ITRReportQuery = z.infer<typeof itrReportQuerySchema>;
export type ServicesReportQuery = z.infer<typeof servicesReportQuerySchema>;
export type PaymentsReportQuery = z.infer<typeof paymentsReportQuerySchema>;
export type OutstandingReportQuery = z.infer<typeof outstandingReportQuerySchema>;
export type DocumentsReportQuery = z.infer<typeof documentsReportQuerySchema>;
export type RemindersReportQuery = z.infer<typeof remindersReportQuerySchema>;
export type StaffWorkloadReportQuery = z.infer<typeof staffWorkloadReportQuerySchema>;
export type AttendanceReportQuery = z.infer<typeof attendanceReportQuerySchema>;
export type ActivityReportQuery = z.infer<typeof activityReportQuerySchema>;
