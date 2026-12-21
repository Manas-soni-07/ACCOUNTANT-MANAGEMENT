import { z } from 'zod';
import { CHECKLIST_TEMPLATE_TYPES } from '../utils/checklistTemplates';
import { isValidFinancialYear, parseCalendarDate } from './gst.validator';

export const DOCUMENT_CATEGORY_VALUES = [
  'PAN_CARD',
  'AADHAAR',
  'GST_CERTIFICATE',
  'ITR_ACKNOWLEDGEMENT',
  'BANK_STATEMENT',
  'FORM_16',
  'TDS_CERTIFICATE',
  'BUSINESS_REGISTRATION',
  'ADDRESS_PROOF',
  'OTHER',
] as const;

export const DOCUMENT_STATUS_VALUES = ['ACTIVE', 'ARCHIVED'] as const;

export const DOCUMENT_REQUEST_STATUS_VALUES = [
  'REQUESTED',
  'RECEIVED',
  'NOT_APPLICABLE',
  'CANCELLED',
] as const;

export const checklistTemplateTypeSchema = z.enum(CHECKLIST_TEMPLATE_TYPES);

export const documentCategorySchema = z.enum(DOCUMENT_CATEGORY_VALUES);
export const documentStatusSchema = z.enum(DOCUMENT_STATUS_VALUES);
export const documentRequestStatusSchema = z.enum(DOCUMENT_REQUEST_STATUS_VALUES);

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
      message: 'Financial year must be in YYYY-YY format (e.g. 2025-26)',
    })
    .nullable()
    .optional()
);

function optionalQueryBoolean(defaultVal: boolean) {
  return z.preprocess((val) => {
    if (val === undefined) return defaultVal;
    if (typeof val === 'boolean') return val;
    if (typeof val === 'string') {
      const n = val.trim().toLowerCase();
      if (n === 'true' || n === '1') return true;
      if (n === 'false' || n === '0') return false;
    }
    return val;
  }, z.boolean().default(defaultVal));
}

export const documentIdParamSchema = z
  .object({
    id: z.string().trim().min(1, 'Document ID is required').max(64),
  })
  .strict();

export const documentClientIdParamSchema = z
  .object({
    clientId: z.string().trim().min(1, 'Client ID is required').max(64),
  })
  .strict();

export const uploadDocumentMetadataSchema = z
  .object({
    clientId: z.string().trim().min(1, 'Client is required').max(64),
    documentName: z
      .string()
      .trim()
      .min(2, 'Document name must be at least 2 characters')
      .max(180, 'Document name must not exceed 180 characters'),
    category: documentCategorySchema,
    financialYear: optionalFinancialYearSchema,
    issueDate: optionalDateSchema,
    expiryDate: optionalDateSchema,
    description: optionalTrimmedString(1000, 'Description'),
    documentRequestId: optionalIdSchema(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.issueDate && data.expiryDate && data.expiryDate < data.issueDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiryDate'],
        message: 'Expiry date cannot be earlier than issue date',
      });
    }
  });

export const updateDocumentMetadataSchema = z
  .object({
    documentName: z
      .string()
      .trim()
      .min(2, 'Document name must be at least 2 characters')
      .max(180, 'Document name must not exceed 180 characters')
      .optional(),
    category: documentCategorySchema.optional(),
    financialYear: optionalFinancialYearSchema,
    issueDate: optionalDateSchema,
    expiryDate: optionalDateSchema,
    description: optionalTrimmedString(1000, 'Description'),
  })
  .strict()
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one metadata field must be provided for update',
  });

export const listDocumentsQuerySchema = z.object({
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
  clientId: z.string().trim().min(1).max(64).optional(),
  category: documentCategorySchema.optional(),
  financialYear: z
    .string()
    .trim()
    .refine(isValidFinancialYear, {
      message: 'Financial year must be in YYYY-YY format',
    })
    .optional(),
  status: documentStatusSchema.optional(),
  expiringWithinDays: z.coerce.number().int().min(1).max(365).optional(),
});

export const expiringDocumentsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
  includeExpired: optionalQueryBoolean(true),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const downloadDocumentQuerySchema = z.object({
  mode: z.enum(['download', 'preview']).default('download'),
});

export const createDocumentRequestSchema = z
  .object({
    clientId: z.string().trim().min(1, 'Client is required').max(64),
    documentName: z
      .string()
      .trim()
      .min(2, 'Requested document name must be at least 2 characters')
      .max(180, 'Requested document name must not exceed 180 characters'),
    category: documentCategorySchema,
    description: optionalTrimmedString(1000, 'Description'),
    templateType: checklistTemplateTypeSchema.nullable().optional(),
    dueDate: optionalDateSchema,
  })
  .strict();

export const updateDocumentRequestSchema = z
  .object({
    documentName: z
      .string()
      .trim()
      .min(2, 'Requested document name must be at least 2 characters')
      .max(180, 'Requested document name must not exceed 180 characters')
      .optional(),
    category: documentCategorySchema.optional(),
    description: optionalTrimmedString(1000, 'Description'),
    templateType: checklistTemplateTypeSchema.nullable().optional(),
    dueDate: optionalDateSchema,
  })
  .strict()
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one field must be provided for update',
  });

export const updateDocumentRequestStatusSchema = z
  .object({
    status: documentRequestStatusSchema,
    receivedDocumentId: optionalIdSchema(),
    description: optionalTrimmedString(1000, 'Description'),
  })
  .strict();

export const listDocumentRequestsQuerySchema = z.object({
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
  clientId: z.string().trim().min(1).max(64).optional(),
  category: documentCategorySchema.optional(),
  templateType: checklistTemplateTypeSchema.optional(),
  status: documentRequestStatusSchema.optional(),
  overdueOnly: optionalQueryBoolean(false),
});

export const applyChecklistTemplateSchema = z
  .object({
    clientId: z.string().trim().min(1, 'Client is required').max(64),
    templateType: checklistTemplateTypeSchema,
    dueDate: optionalDateSchema,
  })
  .strict();

export const checklistClientsQuerySchema = z.object({
  search: z.preprocess(
    (val) => {
      if (typeof val !== 'string') return undefined;
      const trimmed = val.trim();
      return trimmed.length === 0 ? undefined : trimmed;
    },
    z.string().max(100).optional()
  ),
});

export type ApplyChecklistTemplateInput = z.infer<
  typeof applyChecklistTemplateSchema
>;
export type ChecklistClientsQuery = z.infer<typeof checklistClientsQuerySchema>;

export type UploadDocumentMetadataInput = z.infer<
  typeof uploadDocumentMetadataSchema
>;
export type UpdateDocumentMetadataInput = z.infer<
  typeof updateDocumentMetadataSchema
>;
export type ListDocumentsQuery = z.infer<typeof listDocumentsQuerySchema>;
export type ExpiringDocumentsQuery = z.infer<
  typeof expiringDocumentsQuerySchema
>;
export type DownloadDocumentQuery = z.infer<typeof downloadDocumentQuerySchema>;
export type CreateDocumentRequestInput = z.infer<
  typeof createDocumentRequestSchema
>;
export type UpdateDocumentRequestInput = z.infer<
  typeof updateDocumentRequestSchema
>;
export type UpdateDocumentRequestStatusInput = z.infer<
  typeof updateDocumentRequestStatusSchema
>;
export type ListDocumentRequestsQuery = z.infer<
  typeof listDocumentRequestsQuerySchema
>;
