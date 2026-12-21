import { z } from 'zod';
import {
  BillingCycle,
  SubscriptionPlanCode,
  SubscriptionStatus,
} from '../generated/prisma';
import { parseStrictCalendarDate } from './staff.validator';

export const adminLoginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(255),
    password: z.string().min(1).max(72),
  })
  .strict();

export const adminRefreshSchema = z
  .object({
    refreshToken: z.string().trim().min(20).max(512),
  })
  .strict();

export const adminLogoutSchema = z
  .object({
    refreshToken: z.string().trim().min(20).max(512).optional(),
  })
  .strict();

export const adminIdParamSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
  })
  .strict();

export const listAdminOfficesQuerySchema = z
  .object({
    search: z.string().trim().max(120).optional(),
    status: z.nativeEnum(SubscriptionStatus).optional(),
    planCode: z.nativeEnum(SubscriptionPlanCode).optional(),
    isSuspended: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const updateOfficeSuspensionSchema = z
  .object({
    isSuspended: z.boolean(),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.isSuspended && (!data.reason || data.reason.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reason'],
        message: 'Suspension reason is required when suspending an office',
      });
    }
  });

export const updatePlanAdminSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    description: z.union([z.string().trim().max(500), z.null()]).optional(),
    monthlyPriceInr: z.coerce.number().min(0).max(1000000).optional(),
    annualPriceInr: z.coerce.number().min(0).max(10000000).optional(),
    trialDays: z.coerce.number().int().min(0).max(365).optional(),
    gracePeriodDays: z.coerce.number().int().min(0).max(90).optional(),
    maxClients: z.coerce.number().int().min(1).max(100000).optional(),
    maxStaff: z.coerce.number().int().min(1).max(10000).optional(),
    maxStorageBytes: z.coerce.number().int().min(1048576).optional(),
    allowAdvancedReports: z.boolean().optional(),
    allowCsvExport: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const updateOfficeSubscriptionAdminSchema = z
  .object({
    planCode: z.nativeEnum(SubscriptionPlanCode).optional(),
    status: z.nativeEnum(SubscriptionStatus).optional(),
    billingCycle: z.nativeEnum(BillingCycle).optional(),
    extendDays: z.coerce.number().int().min(1).max(3650).optional(),
    currentPeriodEnd: z
      .string()
      .trim()
      .transform((val, ctx) => {
        const dt = parseStrictCalendarDate(val);
        if (!dt) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Invalid calendar date',
          });
          return z.NEVER;
        }
        return dt;
      })
      .optional(),
    notes: z.union([z.string().trim().max(500), z.null()]).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const listAdminAuditLogsQuerySchema = z
  .object({
    action: z.string().trim().max(80).optional(),
    targetOfficeId: z.string().trim().max(64).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export type ListAdminOfficesQuery = z.infer<typeof listAdminOfficesQuerySchema>;
export type UpdatePlanAdminInput = z.infer<typeof updatePlanAdminSchema>;
export type UpdateOfficeSubscriptionAdminInput = z.infer<
  typeof updateOfficeSubscriptionAdminSchema
>;
export type ListAdminAuditLogsQuery = z.infer<
  typeof listAdminAuditLogsQuerySchema
>;
