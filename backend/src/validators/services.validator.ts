import { z } from 'zod';
import { isValidFinancialYear, parseCalendarDate } from './gst.validator';

export const SERVICE_CATEGORY_VALUES = [
  'TDS',
  'PAN',
  'TAN',
  'BUSINESS_REGISTRATION',
  'MSME_UDYAM',
  'OTHER',
] as const;

export const CLIENT_SERVICE_STATUS_VALUES = [
  'NOT_STARTED',
  'IN_PROGRESS',
  'INFORMATION_PENDING',
  'SUBMITTED',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
] as const;

export const SERVICE_QUARTER_VALUES = ['Q1', 'Q2', 'Q3', 'Q4'] as const;

export const SERVICE_REFERENCE_REGEX = /^[A-Z0-9_-]{2,40}$/;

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

function optionalCuidSchema() {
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

const requiredDateSchema = z.preprocess(
  (val) => {
    if (val instanceof Date) return val;
    if (typeof val !== 'string') return val;
    return parseCalendarDate(val) ?? val;
  },
  z.date({ error: 'Enter a valid calendar date (YYYY-MM-DD)' })
);

const optionalDateSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (val instanceof Date) return val;
    if (typeof val !== 'string') return val;
    const trimmed = val.trim();
    if (trimmed.length === 0) return null;
    return parseCalendarDate(trimmed) ?? trimmed;
  },
  z
    .date({ error: 'Enter a valid calendar date (YYYY-MM-DD)' })
    .nullable()
    .optional()
);

const optionalFinancialYearSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val !== 'string') return val;
    const trimmed = val.trim();
    return trimmed.length === 0 ? null : trimmed;
  },
  z
    .string()
    .refine(isValidFinancialYear, {
      message: 'Financial year must be in YYYY-YY format (e.g. 2024-25)',
    })
    .nullable()
    .optional()
);

const optionalQuarterSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val !== 'string') return val;
    const trimmed = val.trim().toUpperCase();
    return trimmed.length === 0 ? null : trimmed;
  },
  z.enum(SERVICE_QUARTER_VALUES).nullable().optional()
);

const optionalServiceReferenceSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val !== 'string') return val;
    const trimmed = val.trim().toUpperCase();
    return trimmed.length === 0 ? null : trimmed;
  },
  z
    .string()
    .regex(
      SERVICE_REFERENCE_REGEX,
      'Service reference must be 2–40 uppercase letters, digits, hyphens, or underscores'
    )
    .nullable()
    .optional()
);

export const serviceCategorySchema = z.enum(SERVICE_CATEGORY_VALUES);
export const clientServiceStatusSchema = z.enum(CLIENT_SERVICE_STATUS_VALUES);
export const serviceQuarterSchema = z.enum(SERVICE_QUARTER_VALUES);

export const serviceIdParamSchema = z
  .object({
    id: z.string().trim().min(1, 'ID is required').max(64),
  })
  .strict();

export const createCatalogueServiceSchema = z
  .object({
    category: serviceCategorySchema,
    serviceName: z
      .string()
      .trim()
      .min(2, 'Service name must be at least 2 characters')
      .max(150, 'Service name must not exceed 150 characters'),
    description: optionalTrimmedString(500, 'Description'),
    isActive: z.boolean().optional(),
  })
  .strict();

export const updateCatalogueServiceSchema = z
  .object({
    serviceName: z
      .string()
      .trim()
      .min(2, 'Service name must be at least 2 characters')
      .max(150, 'Service name must not exceed 150 characters')
      .optional(),
    description: optionalTrimmedString(500, 'Description'),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one field must be provided for update',
  });

export const updateCatalogueStatusSchema = z
  .object({
    isActive: z.boolean({ error: 'isActive boolean is required' }),
  })
  .strict();

export const listCatalogueQuerySchema = z.object({
  category: serviceCategorySchema.optional(),
  includeInactive: z.preprocess((val) => {
    if (val === undefined) return true;
    if (typeof val === 'boolean') return val;
    if (typeof val === 'string') {
      const normalized = val.trim().toLowerCase();
      if (normalized === 'false' || normalized === '0') return false;
      if (normalized === 'true' || normalized === '1') return true;
    }
    return val;
  }, z.boolean().default(true)),
  search: z.preprocess(
    (val) => {
      if (typeof val !== 'string') return undefined;
      const trimmed = val.trim();
      return trimmed.length === 0 ? undefined : trimmed;
    },
    z.string().max(100).optional()
  ),
});

export const createClientServiceSchema = z
  .object({
    clientId: z.string().trim().min(1, 'Client is required').max(64),
    officeServiceId: z
      .string()
      .trim()
      .min(1, 'Service type is required')
      .max(64),
    serviceReference: optionalServiceReferenceSchema,
    financialYear: optionalFinancialYearSchema,
    quarter: optionalQuarterSchema,
    applicationReference: optionalTrimmedString(80, 'Application reference'),
    receivedDate: requiredDateSchema,
    dueDate: optionalDateSchema,
    assignedToId: optionalCuidSchema(),
    notes: optionalTrimmedString(1000, 'Notes'),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.quarter && !data.financialYear) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['financialYear'],
        message: 'Financial year is required when quarter is specified',
      });
    }
    if (data.dueDate && data.dueDate < data.receivedDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dueDate'],
        message: 'Due date cannot be earlier than received date',
      });
    }
  });

export const updateClientServiceSchema = z
  .object({
    officeServiceId: z.string().trim().min(1).max(64).optional(),
    serviceReference: optionalServiceReferenceSchema,
    financialYear: optionalFinancialYearSchema,
    quarter: optionalQuarterSchema,
    applicationReference: optionalTrimmedString(80, 'Application reference'),
    filingStatus: clientServiceStatusSchema.optional(),
    receivedDate: requiredDateSchema.optional(),
    dueDate: optionalDateSchema,
    completionDate: optionalDateSchema,
    assignedToId: optionalCuidSchema(),
    notes: optionalTrimmedString(1000, 'Notes'),
    confirmSubmitted: z.boolean().optional(),
    confirmCompleted: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one field must be provided for update',
  });

export const updateClientServiceStatusSchema = z
  .object({
    filingStatus: clientServiceStatusSchema,
    applicationReference: optionalTrimmedString(80, 'Application reference'),
    completionDate: optionalDateSchema,
    confirmSubmitted: z.boolean().optional(),
    confirmCompleted: z.boolean().optional(),
    notes: optionalTrimmedString(1000, 'Notes'),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.filingStatus === 'SUBMITTED') {
      if (data.confirmSubmitted === false) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['confirmSubmitted'],
          message:
            'Explicit confirmation is required to mark service as SUBMITTED',
        });
      }
      if (!data.applicationReference) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['applicationReference'],
          message:
            'Application or acknowledgement reference is required when marking SUBMITTED',
        });
      }
    }
    if (data.filingStatus === 'COMPLETED') {
      if (data.confirmCompleted === false) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['confirmCompleted'],
          message:
            'Explicit confirmation is required to mark service as COMPLETED',
        });
      }
      if (!data.completionDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['completionDate'],
          message: 'Completion date is required when marking service COMPLETED',
        });
      }
    }
  });

export const listClientServicesQuerySchema = z.object({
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
  category: serviceCategorySchema.optional(),
  officeServiceId: z.string().trim().min(1).max(64).optional(),
  filingStatus: clientServiceStatusSchema.optional(),
  pendingOnly: z
    .preprocess(
      (val) => (val === 'true' ? true : val === 'false' ? false : val),
      z.boolean().optional()
    ),
  financialYear: z
    .string()
    .trim()
    .refine(isValidFinancialYear, {
      message: 'Financial year must be in YYYY-YY format',
    })
    .optional(),
  quarter: serviceQuarterSchema.optional(),
  assignedToId: z.string().trim().min(1).max(64).optional(),
  clientId: z.string().trim().min(1).max(64).optional(),
});

export const upcomingServicesQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(14),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const overdueServicesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type CreateCatalogueServiceInput = z.infer<
  typeof createCatalogueServiceSchema
>;
export type UpdateCatalogueServiceInput = z.infer<
  typeof updateCatalogueServiceSchema
>;
export type UpdateCatalogueStatusInput = z.infer<
  typeof updateCatalogueStatusSchema
>;
export type ListCatalogueQuery = z.infer<typeof listCatalogueQuerySchema>;
export type CreateClientServiceInput = z.infer<
  typeof createClientServiceSchema
>;
export type UpdateClientServiceInput = z.infer<
  typeof updateClientServiceSchema
>;
export type UpdateClientServiceStatusInput = z.infer<
  typeof updateClientServiceStatusSchema
>;
export type ListClientServicesQuery = z.infer<
  typeof listClientServicesQuerySchema
>;
export type UpcomingServicesQuery = z.infer<typeof upcomingServicesQuerySchema>;
export type OverdueServicesQuery = z.infer<typeof overdueServicesQuerySchema>;
