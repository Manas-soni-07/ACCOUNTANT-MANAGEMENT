import { z } from 'zod';
import { INDIAN_GSTIN_REGEX } from './client.validator';

export const MONTHLY_TAX_PERIODS = [
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
  'JAN',
  'FEB',
  'MAR',
] as const;

export const QUARTERLY_TAX_PERIODS = ['Q1', 'Q2', 'Q3', 'Q4'] as const;
export const ANNUAL_TAX_PERIODS = ['ANNUAL'] as const;

export const ARN_REGEX = /^[A-Z0-9]{15,20}$/;
export const FINANCIAL_YEAR_REGEX = /^(\d{4})-(\d{2})$/;
const ISO_DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseCalendarDate(value: string): Date | null {
  const trimmed = value.trim();
  const dateOnlyMatch = ISO_DATE_ONLY_REGEX.exec(trimmed);
  if (dateOnlyMatch && dateOnlyMatch[1] && dateOnlyMatch[2] && dateOnlyMatch[3]) {
    const year = Number.parseInt(dateOnlyMatch[1], 10);
    const month = Number.parseInt(dateOnlyMatch[2], 10);
    const day = Number.parseInt(dateOnlyMatch[3], 10);
    const dt = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    if (
      dt.getUTCFullYear() === year &&
      dt.getUTCMonth() === month - 1 &&
      dt.getUTCDate() === day
    ) {
      return dt;
    }
    return null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed;
}

export function isValidFinancialYear(fy: string): boolean {
  const match = FINANCIAL_YEAR_REGEX.exec(fy.trim());
  if (!match || !match[1] || !match[2]) return false;
  const startYear = Number.parseInt(match[1], 10);
  const endShort = Number.parseInt(match[2], 10);
  if (startYear < 2017 || startYear > 2100) return false;
  return (startYear + 1) % 100 === endShort;
}

export function isValidTaxPeriodForFrequency(
  frequency: 'MONTHLY' | 'QUARTERLY' | 'ANNUALLY',
  taxPeriod: string
): boolean {
  const normalized = taxPeriod.trim().toUpperCase();
  if (frequency === 'MONTHLY') {
    return (MONTHLY_TAX_PERIODS as readonly string[]).includes(normalized);
  }
  if (frequency === 'QUARTERLY') {
    return (QUARTERLY_TAX_PERIODS as readonly string[]).includes(normalized);
  }
  return (ANNUAL_TAX_PERIODS as readonly string[]).includes(normalized);
}

export function isValidFrequencyForReturnType(
  returnType: 'GSTR1' | 'GSTR3B' | 'CMP08' | 'GSTR4',
  frequency: 'MONTHLY' | 'QUARTERLY' | 'ANNUALLY'
): boolean {
  if (returnType === 'GSTR1' || returnType === 'GSTR3B') {
    return frequency === 'MONTHLY' || frequency === 'QUARTERLY';
  }
  if (returnType === 'CMP08') {
    return frequency === 'QUARTERLY';
  }
  return frequency === 'ANNUALLY';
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

const gstinSchema = z.preprocess(
  (val) => {
    if (typeof val !== 'string') return val;
    return val.trim().replace(/\s+/g, '').toUpperCase();
  },
  z
    .string()
    .regex(
      INDIAN_GSTIN_REGEX,
      'GSTIN must follow valid 15-character Indian format (e.g. 27ABCDE1234F1Z5)'
    )
);

const normalizedReturnTypeSchema = z.preprocess(
  (val) => {
    if (typeof val !== 'string') return val;
    const cleaned = val.trim().toUpperCase().replace(/-/g, '');
    return cleaned;
  },
  z.enum(['GSTR1', 'GSTR3B', 'CMP08', 'GSTR4'])
);

export const gstRegistrationTypeSchema = z.enum([
  'REGULAR',
  'COMPOSITION',
  'QRMP',
  'SEZ',
  'ISD',
  'CASUAL',
]);

export const gstRegistrationStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);
export const gstFilingFrequencySchema = z.enum([
  'MONTHLY',
  'QUARTERLY',
  'ANNUALLY',
]);
export const gstFilingStatusSchema = z.enum([
  'NOT_STARTED',
  'IN_PROGRESS',
  'READY_TO_FILE',
  'FILED',
  'NOT_APPLICABLE',
]);

const requiredDateSchema = z.preprocess(
  (val) => {
    if (val instanceof Date) return val;
    if (typeof val !== 'string') return val;
    return parseCalendarDate(val) ?? val;
  },
  z.date({ error: 'Enter a valid date (YYYY-MM-DD)' })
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
  z.date({ error: 'Enter a valid date (YYYY-MM-DD)' }).nullable().optional()
);

const optionalArnSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val !== 'string') return val;
    const cleaned = val.trim().replace(/\s+/g, '').toUpperCase();
    return cleaned.length === 0 ? null : cleaned;
  },
  z
    .string()
    .regex(
      ARN_REGEX,
      'ARN must be 15-20 uppercase alphanumeric characters (e.g. AA2704250123456)'
    )
    .nullable()
    .optional()
);

const financialYearSchema = z
  .string()
  .trim()
  .refine(isValidFinancialYear, {
    message: 'Financial year must be in YYYY-YY format (e.g. 2025-26)',
  });

const taxPeriodSchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .refine(
    (v) =>
      (MONTHLY_TAX_PERIODS as readonly string[]).includes(v) ||
      (QUARTERLY_TAX_PERIODS as readonly string[]).includes(v) ||
      (ANNUAL_TAX_PERIODS as readonly string[]).includes(v),
    {
      message:
        'Tax period must be APR..MAR (monthly), Q1..Q4 (quarterly), or ANNUAL',
    }
  );

const optionalCuidSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val !== 'string') return val;
    const trimmed = val.trim();
    return trimmed.length === 0 ? null : trimmed;
  },
  z.string().min(1).max(64).nullable().optional()
);

export const gstIdParamSchema = z
  .object({
    id: z.string().trim().min(1, 'ID is required').max(64),
  })
  .strict();

export const createGSTRegistrationSchema = z
  .object({
    clientId: z.string().trim().min(1, 'Client is required').max(64),
    gstin: gstinSchema,
    legalName: optionalTrimmedString(150, 'Legal name'),
    tradeName: optionalTrimmedString(150, 'Trade name'),
    registrationType: gstRegistrationTypeSchema.nullable().optional(),
  })
  .strict();

export const updateGSTRegistrationSchema = z
  .object({
    gstin: gstinSchema.optional(),
    legalName: optionalTrimmedString(150, 'Legal name'),
    tradeName: optionalTrimmedString(150, 'Trade name'),
    registrationType: gstRegistrationTypeSchema.nullable().optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one field must be provided for update',
  });

export const updateGSTRegistrationStatusSchema = z
  .object({
    status: gstRegistrationStatusSchema,
  })
  .strict();

export const listGSTRegistrationsQuerySchema = z.object({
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
  status: gstRegistrationStatusSchema.optional(),
  clientId: z.string().trim().min(1).max(64).optional(),
  registrationType: gstRegistrationTypeSchema.optional(),
});

export const createGSTReturnSchema = z
  .object({
    clientId: z.string().trim().min(1).max(64).optional(),
    gstRegistrationId: z
      .string()
      .trim()
      .min(1, 'GST registration is required')
      .max(64),
    returnType: normalizedReturnTypeSchema,
    filingFrequency: gstFilingFrequencySchema,
    financialYear: financialYearSchema,
    taxPeriod: taxPeriodSchema,
    dueDate: requiredDateSchema,
    assignedToId: optionalCuidSchema,
    notes: optionalTrimmedString(1000, 'Notes'),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (!isValidFrequencyForReturnType(data.returnType, data.filingFrequency)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['filingFrequency'],
        message: `${data.returnType} does not support ${data.filingFrequency} frequency`,
      });
    }
    if (!isValidTaxPeriodForFrequency(data.filingFrequency, data.taxPeriod)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['taxPeriod'],
        message: `Tax period ${data.taxPeriod} is invalid for ${data.filingFrequency} filing frequency`,
      });
    }
  });

export const updateGSTReturnSchema = z
  .object({
    returnType: normalizedReturnTypeSchema.optional(),
    filingFrequency: gstFilingFrequencySchema.optional(),
    financialYear: financialYearSchema.optional(),
    taxPeriod: taxPeriodSchema.optional(),
    dueDate: requiredDateSchema.optional(),
    filingStatus: gstFilingStatusSchema.optional(),
    filingDate: optionalDateSchema,
    arn: optionalArnSchema,
    assignedToId: optionalCuidSchema,
    notes: optionalTrimmedString(1000, 'Notes'),
    confirmFiled: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one field must be provided for update',
  });

export const updateGSTReturnStatusSchema = z
  .object({
    filingStatus: gstFilingStatusSchema,
    filingDate: optionalDateSchema,
    arn: optionalArnSchema,
    confirmFiled: z.boolean().optional(),
    notes: optionalTrimmedString(1000, 'Notes'),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.filingStatus === 'FILED') {
      if (!data.filingDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['filingDate'],
          message: 'Filing date is required when marking a return as FILED',
        });
      }
      if (!data.arn) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['arn'],
          message: 'ARN is required when marking a return as FILED',
        });
      }
      if (data.confirmFiled === false) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['confirmFiled'],
          message: 'Explicit confirmation is required to mark a return FILED',
        });
      }
    }
  });

export const listGSTReturnsQuerySchema = z.object({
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
  financialYear: z
    .string()
    .trim()
    .refine(isValidFinancialYear, {
      message: 'Invalid financial year format',
    })
    .optional(),
  taxPeriod: taxPeriodSchema.optional(),
  returnType: normalizedReturnTypeSchema.optional(),
  filingStatus: gstFilingStatusSchema.optional(),
  pendingOnly: z
    .preprocess(
      (val) => (val === 'true' ? true : val === 'false' ? false : val),
      z.boolean().optional()
    ),
  assignedToId: z.string().trim().min(1).max(64).optional(),
  clientId: z.string().trim().min(1).max(64).optional(),
  gstRegistrationId: z.string().trim().min(1).max(64).optional(),
});

export const upcomingGSTReturnsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(14),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const overdueGSTReturnsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type CreateGSTRegistrationInput = z.infer<
  typeof createGSTRegistrationSchema
>;
export type UpdateGSTRegistrationInput = z.infer<
  typeof updateGSTRegistrationSchema
>;
export type UpdateGSTRegistrationStatusInput = z.infer<
  typeof updateGSTRegistrationStatusSchema
>;
export type ListGSTRegistrationsQuery = z.infer<
  typeof listGSTRegistrationsQuerySchema
>;
export type CreateGSTReturnInput = z.infer<typeof createGSTReturnSchema>;
export type UpdateGSTReturnInput = z.infer<typeof updateGSTReturnSchema>;
export type UpdateGSTReturnStatusInput = z.infer<
  typeof updateGSTReturnStatusSchema
>;
export type ListGSTReturnsQuery = z.infer<typeof listGSTReturnsQuerySchema>;
export type UpcomingGSTReturnsQuery = z.infer<
  typeof upcomingGSTReturnsQuerySchema
>;
export type OverdueGSTReturnsQuery = z.infer<
  typeof overdueGSTReturnsQuerySchema
>;
