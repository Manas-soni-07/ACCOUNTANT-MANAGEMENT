import { z } from 'zod';
import { isValidFinancialYear, parseCalendarDate } from './gst.validator';

export const ITR_ACKNOWLEDGEMENT_REGEX = /^\d{15}$/;

export function isMatchingAssessmentYear(
  financialYear: string,
  assessmentYear: string
): boolean {
  if (!isValidFinancialYear(financialYear) || !isValidFinancialYear(assessmentYear)) {
    return false;
  }
  const fyStart = Number.parseInt(financialYear.trim().slice(0, 4), 10);
  const ayStart = Number.parseInt(assessmentYear.trim().slice(0, 4), 10);
  return ayStart === fyStart + 1;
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

const normalizedITRTypeSchema = z.preprocess(
  (val) => {
    if (typeof val !== 'string') return val;
    return val.trim().toUpperCase().replace(/-/g, '');
  },
  z.enum(['ITR1', 'ITR2', 'ITR3', 'ITR4', 'ITR5', 'ITR6', 'ITR7', 'ITRU'])
);

export const itrFilingNatureSchema = z.enum([
  'ORIGINAL',
  'REVISED',
  'BELATED',
  'UPDATED',
]);

export const itrFilingStatusSchema = z.enum([
  'NOT_STARTED',
  'IN_PROGRESS',
  'INFORMATION_PENDING',
  'READY_TO_FILE',
  'FILED',
  'NOT_APPLICABLE',
]);

export const itrEVerificationStatusSchema = z.enum([
  'NOT_STARTED',
  'PENDING',
  'VERIFIED',
]);

const fyOrAySchema = z
  .string()
  .trim()
  .refine(isValidFinancialYear, {
    message: 'Year must be in YYYY-YY format (e.g. 2024-25)',
  });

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

const optionalAcknowledgementSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val !== 'string') return val;
    const cleaned = val.trim().replace(/\s+/g, '');
    return cleaned.length === 0 ? null : cleaned;
  },
  z
    .string()
    .regex(
      ITR_ACKNOWLEDGEMENT_REGEX,
      'Acknowledgement number must be a 15-digit numeric string'
    )
    .nullable()
    .optional()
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

const optionalRevisionNumberSchema = z.preprocess(
  (val) => {
    if (val === undefined || val === null || val === '') return undefined;
    if (typeof val === 'string') return Number(val);
    return val;
  },
  z
    .number({ error: 'Revision number must be an integer' })
    .int('Revision number must be an integer')
    .min(0, 'Revision number cannot be negative')
    .max(99, 'Revision number cannot exceed 99')
    .optional()
);

export const itrIdParamSchema = z
  .object({
    id: z.string().trim().min(1, 'Return ID is required').max(64),
  })
  .strict();

export const createITRSchema = z
  .object({
    clientId: z.string().trim().min(1, 'Client is required').max(64),
    returnType: normalizedITRTypeSchema,
    financialYear: fyOrAySchema,
    assessmentYear: fyOrAySchema,
    filingNature: itrFilingNatureSchema.default('ORIGINAL'),
    revisionNumber: optionalRevisionNumberSchema,
    dueDate: requiredDateSchema,
    assignedToId: optionalCuidSchema,
    notes: optionalTrimmedString(1000, 'Notes'),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (!isMatchingAssessmentYear(data.financialYear, data.assessmentYear)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['assessmentYear'],
        message:
          'Assessment year must immediately follow financial year (e.g. FY 2024-25 -> AY 2025-26)',
      });
    }
    if (data.filingNature === 'REVISED') {
      if (data.revisionNumber !== undefined && data.revisionNumber < 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['revisionNumber'],
          message: 'Revision number must be at least 1 for revised returns',
        });
      }
    } else if (
      (data.filingNature === 'ORIGINAL' || data.filingNature === 'BELATED') &&
      data.revisionNumber !== undefined &&
      data.revisionNumber > 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['revisionNumber'],
        message:
          'Revision number is only applicable for REVISED or UPDATED returns',
      });
    }
  });

export const updateITRSchema = z
  .object({
    returnType: normalizedITRTypeSchema.optional(),
    financialYear: fyOrAySchema.optional(),
    assessmentYear: fyOrAySchema.optional(),
    filingNature: itrFilingNatureSchema.optional(),
    revisionNumber: optionalRevisionNumberSchema,
    dueDate: requiredDateSchema.optional(),
    filingStatus: itrFilingStatusSchema.optional(),
    filingDate: optionalDateSchema,
    acknowledgementNumber: optionalAcknowledgementSchema,
    eVerificationStatus: itrEVerificationStatusSchema.optional(),
    eVerificationDate: optionalDateSchema,
    assignedToId: optionalCuidSchema,
    notes: optionalTrimmedString(1000, 'Notes'),
    confirmFiled: z.boolean().optional(),
    confirmVerified: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one field must be provided for update',
  });

export const updateITRStatusSchema = z
  .object({
    filingStatus: itrFilingStatusSchema,
    filingDate: optionalDateSchema,
    acknowledgementNumber: optionalAcknowledgementSchema,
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
          message: 'Filing date is required when marking ITR as FILED',
        });
      }
      if (!data.acknowledgementNumber) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['acknowledgementNumber'],
          message:
            '15-digit acknowledgement number is required when marking ITR as FILED',
        });
      }
      if (data.confirmFiled === false) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['confirmFiled'],
          message: 'Explicit confirmation is required to mark ITR as FILED',
        });
      }
    }
  });

export const updateITRVerificationSchema = z
  .object({
    eVerificationStatus: itrEVerificationStatusSchema,
    eVerificationDate: optionalDateSchema,
    confirmVerified: z.boolean().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.eVerificationStatus === 'VERIFIED') {
      if (!data.eVerificationDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['eVerificationDate'],
          message:
            'E-verification date is required when marking return VERIFIED',
        });
      }
      if (data.confirmVerified === false) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['confirmVerified'],
          message:
            'Explicit confirmation is required to mark e-verification complete',
        });
      }
    }
  });

export const listITRQuerySchema = z.object({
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
  assessmentYear: fyOrAySchema.optional(),
  financialYear: fyOrAySchema.optional(),
  returnType: normalizedITRTypeSchema.optional(),
  filingNature: itrFilingNatureSchema.optional(),
  filingStatus: itrFilingStatusSchema.optional(),
  pendingOnly: z
    .preprocess(
      (val) => (val === 'true' ? true : val === 'false' ? false : val),
      z.boolean().optional()
    ),
  eVerificationStatus: itrEVerificationStatusSchema.optional(),
  assignedToId: z.string().trim().min(1).max(64).optional(),
  clientId: z.string().trim().min(1).max(64).optional(),
});

export const upcomingITRQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(14),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const overdueITRQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type CreateITRInput = z.infer<typeof createITRSchema>;
export type UpdateITRInput = z.infer<typeof updateITRSchema>;
export type UpdateITRStatusInput = z.infer<typeof updateITRStatusSchema>;
export type UpdateITRVerificationInput = z.infer<
  typeof updateITRVerificationSchema
>;
export type ListITRQuery = z.infer<typeof listITRQuerySchema>;
export type UpcomingITRQuery = z.infer<typeof upcomingITRQuerySchema>;
export type OverdueITRQuery = z.infer<typeof overdueITRQuerySchema>;
