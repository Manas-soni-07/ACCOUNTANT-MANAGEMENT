import { z } from 'zod';
import { zonedDateTimeToUtc } from '../utils/timezone';
import { parseCalendarDate } from './gst.validator';

export const REMINDER_TYPE_VALUES = [
  'GENERAL',
  'CLIENT_FOLLOW_UP',
  'DOCUMENT_PENDING',
  'GST_DEADLINE',
  'ITR_DEADLINE',
  'SERVICE_DEADLINE',
  'PAYMENT_FOLLOW_UP',
  'OTHER',
] as const;

export const REMINDER_PRIORITY_VALUES = [
  'LOW',
  'MEDIUM',
  'HIGH',
  'URGENT',
] as const;

export const REMINDER_STATUS_VALUES = [
  'PENDING',
  'COMPLETED',
  'CANCELLED',
] as const;

export const reminderTypeSchema = z.enum(REMINDER_TYPE_VALUES);
export const reminderPrioritySchema = z.enum(REMINDER_PRIORITY_VALUES);
export const reminderStatusSchema = z.enum(REMINDER_STATUS_VALUES);

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATETIME_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;
const ZONED_DATETIME_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export function parseReminderDueAt(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (DATE_ONLY_REGEX.test(trimmed)) {
    if (!parseCalendarDate(trimmed)) return null;
    return zonedDateTimeToUtc(trimmed, 18, 0, 0, 0);
  }

  const localMatch = LOCAL_DATETIME_REGEX.exec(trimmed);
  if (localMatch) {
    const datePart = `${localMatch[1]}-${localMatch[2]}-${localMatch[3]}`;
    if (!parseCalendarDate(datePart)) return null;
    const hh = Number.parseInt(localMatch[4] ?? '0', 10);
    const mm = Number.parseInt(localMatch[5] ?? '0', 10);
    const ss = Number.parseInt(localMatch[6] ?? '0', 10);
    if (hh > 23 || mm > 59 || ss > 59) return null;
    return zonedDateTimeToUtc(datePart, hh, mm, ss, 0);
  }

  if (ZONED_DATETIME_REGEX.test(trimmed)) {
    const datePart = trimmed.slice(0, 10);
    if (!parseCalendarDate(datePart)) return null;
    const dt = new Date(trimmed);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  return null;
}

function optionalTrimmedString(maxLength: number, label: string) {
  return z.preprocess(
    (val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      if (typeof val !== 'string') return val;
      const trimmed = val.trim();
      return trimmed.length === 0 ? null : trimmed;
    },
    z
      .string()
      .max(maxLength, `${label} must not exceed ${maxLength} characters`)
      .nullable()
      .optional()
  );
}

function optionalIdSchema() {
  return z.preprocess(
    (val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      if (typeof val !== 'string') return val;
      const trimmed = val.trim();
      return trimmed.length === 0 ? null : trimmed;
    },
    z.string().min(1).max(64).nullable().optional()
  );
}

const requiredDueAtSchema = z.preprocess(
  (val) => parseReminderDueAt(val) ?? val,
  z.date({ error: 'Enter a valid due date/time (YYYY-MM-DD or YYYY-MM-DD HH:mm)' })
);

const optionalQueryDateSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (typeof val !== 'string') return val;
    const trimmed = val.trim();
    if (trimmed.length === 0) return undefined;
    return parseCalendarDate(trimmed) ?? trimmed;
  },
  z.date({ error: 'Enter a valid filter date (YYYY-MM-DD)' }).optional()
);

export const reminderIdParamSchema = z
  .object({
    id: z.string().trim().min(1, 'Reminder ID is required').max(64),
  })
  .strict();

export const createReminderSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(2, 'Title must be at least 2 characters')
      .max(180, 'Title must not exceed 180 characters'),
    description: optionalTrimmedString(1000, 'Description'),
    followUpNotes: optionalTrimmedString(2000, 'Follow-up notes'),
    reminderType: reminderTypeSchema.default('GENERAL'),
    priority: reminderPrioritySchema.default('MEDIUM'),
    dueAt: requiredDueAtSchema,
    clientId: optionalIdSchema(),
    assignedToId: optionalIdSchema(),
    gstReturnId: optionalIdSchema(),
    incomeTaxReturnId: optionalIdSchema(),
    clientServiceId: optionalIdSchema(),
    documentRequestId: optionalIdSchema(),
  })
  .strict();

export const updateReminderSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(2, 'Title must be at least 2 characters')
      .max(180, 'Title must not exceed 180 characters')
      .optional(),
    description: optionalTrimmedString(1000, 'Description'),
    followUpNotes: optionalTrimmedString(2000, 'Follow-up notes'),
    reminderType: reminderTypeSchema.optional(),
    priority: reminderPrioritySchema.optional(),
    dueAt: requiredDueAtSchema.optional(),
    clientId: optionalIdSchema(),
    assignedToId: optionalIdSchema(),
    gstReturnId: optionalIdSchema(),
    incomeTaxReturnId: optionalIdSchema(),
    clientServiceId: optionalIdSchema(),
    documentRequestId: optionalIdSchema(),
  })
  .strict()
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one field must be provided for update',
  });

export const updateReminderStatusSchema = z
  .object({
    status: reminderStatusSchema,
    followUpNotes: optionalTrimmedString(2000, 'Follow-up notes'),
  })
  .strict();

export const listRemindersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.preprocess(
      (val) => {
        if (typeof val !== 'string') return undefined;
        const trimmed = val.trim();
        return trimmed.length === 0 ? undefined : trimmed;
      },
      z.string().max(100).optional()
    ),
    reminderType: reminderTypeSchema.optional(),
    priority: reminderPrioritySchema.optional(),
    status: reminderStatusSchema.optional(),
    assignedToId: z.string().trim().min(1).max(64).optional(),
    clientId: z.string().trim().min(1).max(64).optional(),
    dateFrom: optionalQueryDateSchema,
    dateTo: optionalQueryDateSchema,
  })
  .superRefine((data, ctx) => {
    if (data.dateFrom && data.dateTo && data.dateFrom > data.dateTo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dateTo'],
        message: 'End date cannot be earlier than start date',
      });
    }
  });

export const upcomingRemindersQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(7),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const overdueRemindersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type CreateReminderInput = z.infer<typeof createReminderSchema>;
export type UpdateReminderInput = z.infer<typeof updateReminderSchema>;
export type UpdateReminderStatusInput = z.infer<
  typeof updateReminderStatusSchema
>;
export type ListRemindersQuery = z.infer<typeof listRemindersQuerySchema>;
export type UpcomingRemindersQuery = z.infer<
  typeof upcomingRemindersQuerySchema
>;
export type OverdueRemindersQuery = z.infer<typeof overdueRemindersQuerySchema>;
