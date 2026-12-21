import { z } from 'zod';
import { AttendanceStatus } from '../generated/prisma';
import { parseStrictCalendarDate } from './staff.validator';

const dateKeySchema = z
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

const optionalDateTimeSchema = z.union([
  z.string().trim().transform((val, ctx) => {
    const dt = new Date(val);
    if (Number.isNaN(dt.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid timestamp',
      });
      return z.NEVER;
    }
    return dt;
  }),
  z.null(),
]);

export const attendanceIdParamSchema = z
  .object({
    id: z.string().trim().min(1, 'Attendance ID is required').max(64),
  })
  .strict();

export const attendanceStaffIdParamSchema = z
  .object({
    staffId: z.string().trim().min(1, 'Staff ID is required').max(64),
  })
  .strict();

export const markAttendanceSchema = z
  .object({
    staffUserId: z.string().trim().min(1, 'Staff user ID is required').max(64),
    attendanceDate: dateKeySchema,
    status: z.nativeEnum(AttendanceStatus),
    checkInAt: optionalDateTimeSchema.optional(),
    checkOutAt: optionalDateTimeSchema.optional(),
    notes: z.union([z.string().trim().max(500), z.null()]).optional(),
  })
  .strict();

export const updateAttendanceSchema = z
  .object({
    status: z.nativeEnum(AttendanceStatus).optional(),
    checkInAt: optionalDateTimeSchema.optional(),
    checkOutAt: optionalDateTimeSchema.optional(),
    notes: z.union([z.string().trim().max(500), z.null()]).optional(),
  })
  .strict();

export const listAttendanceQuerySchema = z
  .object({
    dateFrom: dateKeySchema.optional(),
    dateTo: dateKeySchema.optional(),
    staffId: z.string().trim().max(64).optional(),
    status: z.nativeEnum(AttendanceStatus).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const todayAttendanceQuerySchema = z
  .object({
    date: dateKeySchema.optional(),
  })
  .strict();

export const monthlyAttendanceQuerySchema = z
  .object({
    month: z
      .string()
      .trim()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be in YYYY-MM format')
      .optional(),
    staffId: z.string().trim().max(64).optional(),
  })
  .strict();

export const staffAttendanceMonthQuerySchema = z
  .object({
    month: z
      .string()
      .trim()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be in YYYY-MM format')
      .optional(),
  })
  .strict();

export type MarkAttendanceInput = z.infer<typeof markAttendanceSchema>;
export type UpdateAttendanceInput = z.infer<typeof updateAttendanceSchema>;
export type ListAttendanceQuery = z.infer<typeof listAttendanceQuerySchema>;
export type TodayAttendanceQuery = z.infer<typeof todayAttendanceQuerySchema>;
export type MonthlyAttendanceQuery = z.infer<typeof monthlyAttendanceQuerySchema>;
export type StaffAttendanceMonthQuery = z.infer<typeof staffAttendanceMonthQuerySchema>;
