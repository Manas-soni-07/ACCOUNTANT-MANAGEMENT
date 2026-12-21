import { z } from 'zod';
import { AssignmentWorkType, WorkAssignmentStatus } from '../generated/prisma';

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must not exceed 72 characters')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number');

export function parseStrictCalendarDate(value: string): Date | null {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [yStr = '0', mStr = '0', dStr = '0'] = trimmed.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    const d = Number(dStr);
    const dt = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
    if (
      Number.isNaN(dt.getTime()) ||
      dt.getUTCFullYear() !== y ||
      dt.getUTCMonth() !== m - 1 ||
      dt.getUTCDate() !== d
    ) {
      return null;
    }
    return dt;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed;
}

const strictDateSchema = z.string().trim().transform((val, ctx) => {
  const parsed = parseStrictCalendarDate(val);
  if (!parsed) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Invalid calendar date',
    });
    return z.NEVER;
  }
  return parsed;
});

const employeeCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(2, 'Employee code must be at least 2 characters')
  .max(40, 'Employee code must not exceed 40 characters')
  .regex(
    /^[A-Z0-9_-]+$/,
    'Employee code can contain only letters, numbers, hyphens, and underscores'
  );

const phoneSchema = z
  .string()
  .trim()
  .min(7, 'Phone number must be at least 7 characters')
  .max(20, 'Phone number must not exceed 20 characters')
  .regex(/^[0-9+\-\s()]+$/, 'Invalid phone number format');

export const staffIdParamSchema = z
  .object({
    id: z.string().trim().min(1, 'Staff ID is required').max(64),
  })
  .strict();

export const assignmentIdParamSchema = z
  .object({
    assignmentId: z.string().trim().min(1, 'Assignment ID is required').max(64),
  })
  .strict();

export const createStaffSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120),
    email: z.string().trim().toLowerCase().email('Invalid email address').max(255),
    password: passwordSchema,
    phone: phoneSchema.optional(),
    employeeCode: employeeCodeSchema.optional(),
    designation: z.string().trim().min(2, 'Designation must be at least 2 characters').max(100).optional(),
    joiningDate: strictDateSchema.optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const updateStaffSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: z.union([phoneSchema, z.null()]).optional(),
    employeeCode: z.union([employeeCodeSchema, z.null()]).optional(),
    designation: z.union([z.string().trim().min(2).max(100), z.null()]).optional(),
    joiningDate: z.union([strictDateSchema, z.null()]).optional(),
    notes: z.union([z.string().trim().max(1000), z.null()]).optional(),
  })
  .strict();

export const updateStaffStatusSchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

export const listStaffQuerySchema = z
  .object({
    search: z.string().trim().max(120).optional(),
    isActive: z
      .enum(['true', 'false'])
      .transform((val) => val === 'true')
      .optional(),
    designation: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const createWorkAssignmentSchema = z
  .object({
    assignedToId: z.string().trim().min(1, 'Assignee is required').max(64),
    workType: z.nativeEnum(AssignmentWorkType),
    clientId: z.string().trim().min(1).max(64).optional(),
    gstReturnId: z.string().trim().min(1).max(64).optional(),
    incomeTaxReturnId: z.string().trim().min(1).max(64).optional(),
    clientServiceId: z.string().trim().min(1).max(64).optional(),
    documentRequestId: z.string().trim().min(1).max(64).optional(),
    reminderId: z.string().trim().min(1).max(64).optional(),
    title: z.string().trim().min(2).max(180).optional(),
    dueDate: strictDateSchema.optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const linkMap: Record<AssignmentWorkType, string | undefined> = {
      GST_RETURN: data.gstReturnId,
      ITR_RETURN: data.incomeTaxReturnId,
      CLIENT_SERVICE: data.clientServiceId,
      DOCUMENT_REQUEST: data.documentRequestId,
      REMINDER: data.reminderId,
    };

    const providedLinks = Object.entries(linkMap)
      .filter(([, val]) => Boolean(val))
      .map(([key]) => key);

    if (!linkMap[data.workType]) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Target record ID is required for workType ${data.workType}`,
      });
    }

    if (providedLinks.length !== 1 || providedLinks[0] !== data.workType) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide exactly one target record matching workType',
      });
    }
  });

export const reassignWorkAssignmentSchema = z
  .object({
    assignedToId: z.string().trim().min(1, 'New assignee is required').max(64),
    dueDate: z.union([strictDateSchema, z.null()]).optional(),
    notes: z.union([z.string().trim().max(1000), z.null()]).optional(),
  })
  .strict();

export const updateWorkAssignmentStatusSchema = z
  .object({
    status: z.enum([
      WorkAssignmentStatus.PENDING,
      WorkAssignmentStatus.IN_PROGRESS,
      WorkAssignmentStatus.COMPLETED,
      WorkAssignmentStatus.CANCELLED,
    ]),
    staffNotes: z.union([z.string().trim().max(1000), z.null()]).optional(),
    notes: z.union([z.string().trim().max(1000), z.null()]).optional(),
    dueDate: z.union([strictDateSchema, z.null()]).optional(),
  })
  .strict();

export const listWorkAssignmentsQuerySchema = z
  .object({
    staffId: z.string().trim().max(64).optional(),
    clientId: z.string().trim().max(64).optional(),
    workType: z.nativeEnum(AssignmentWorkType).optional(),
    status: z.nativeEnum(WorkAssignmentStatus).optional(),
    overdue: z
      .enum(['true', 'false'])
      .transform((val) => val === 'true')
      .optional(),
    includeHistory: z
      .enum(['true', 'false'])
      .transform((val) => val === 'true')
      .optional(),
    search: z.string().trim().max(120).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const staffAttendanceQuerySchema = z
  .object({
    month: z
      .string()
      .trim()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be in YYYY-MM format')
      .optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(31),
  })
  .strict();

export type CreateStaffInput = z.infer<typeof createStaffSchema>;
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
export type ListStaffQuery = z.infer<typeof listStaffQuerySchema>;
export type CreateWorkAssignmentInput = z.infer<typeof createWorkAssignmentSchema>;
export type ReassignWorkAssignmentInput = z.infer<typeof reassignWorkAssignmentSchema>;
export type UpdateWorkAssignmentStatusInput = z.infer<typeof updateWorkAssignmentStatusSchema>;
export type ListWorkAssignmentsQuery = z.infer<typeof listWorkAssignmentsQuerySchema>;
export type StaffAttendanceQuery = z.infer<typeof staffAttendanceQuerySchema>;
