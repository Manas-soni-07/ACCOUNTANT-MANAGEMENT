import { z } from 'zod';

export const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;
export const INDIAN_PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const INDIAN_GSTIN_REGEX =
  /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const INDIAN_PINCODE_REGEX = /^[1-9]\d{5}$/;
export const CLIENT_CODE_REGEX = /^[A-Z0-9_-]{2,40}$/;

export function normalizeIndianMobile(value: string): string {
  const compact = value.trim().replace(/[\s\-()]/g, '');
  if (compact.startsWith('+91')) {
    return compact.slice(3);
  }
  if (compact.length === 12 && compact.startsWith('91')) {
    return compact.slice(2);
  }
  if (compact.length === 11 && compact.startsWith('0')) {
    return compact.slice(1);
  }
  return compact;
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

const requiredNameSchema = z
  .string()
  .trim()
  .min(2, 'Client name must be at least 2 characters')
  .max(150, 'Client name must not exceed 150 characters');

const requiredMobileSchema = z
  .string()
  .trim()
  .transform(normalizeIndianMobile)
  .refine((val) => INDIAN_MOBILE_REGEX.test(val), {
    message: 'Enter a valid 10-digit Indian mobile number',
  });

const optionalMobileSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val !== 'string') return val;
    const normalized = normalizeIndianMobile(val);
    return normalized.length === 0 ? null : normalized;
  },
  z
    .string()
    .regex(INDIAN_MOBILE_REGEX, 'Enter a valid 10-digit alternate mobile number')
    .nullable()
    .optional()
);

const optionalEmailSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val !== 'string') return val;
    const trimmed = val.trim().toLowerCase();
    return trimmed.length === 0 ? null : trimmed;
  },
  z
    .string()
    .email('Invalid email address')
    .max(255, 'Email must not exceed 255 characters')
    .nullable()
    .optional()
);

const optionalPincodeSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val !== 'string') return val;
    const trimmed = val.trim();
    return trimmed.length === 0 ? null : trimmed;
  },
  z
    .string()
    .regex(INDIAN_PINCODE_REGEX, 'Pincode must be a valid 6-digit Indian PIN code')
    .nullable()
    .optional()
);

const optionalPanSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val !== 'string') return val;
    const cleaned = val.trim().replace(/\s+/g, '').toUpperCase();
    return cleaned.length === 0 ? null : cleaned;
  },
  z
    .string()
    .regex(INDIAN_PAN_REGEX, 'PAN must follow valid Indian format (e.g. ABCDE1234F)')
    .nullable()
    .optional()
);

const optionalGstinSchema = z.preprocess(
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
      INDIAN_GSTIN_REGEX,
      'GSTIN must follow valid 15-character Indian format (e.g. 27ABCDE1234F1Z5)'
    )
    .nullable()
    .optional()
);

const optionalClientCodeSchema = z.preprocess(
  (val) => {
    if (val === undefined || val === null) return undefined;
    if (typeof val !== 'string') return val;
    const cleaned = val.trim().toUpperCase();
    return cleaned.length === 0 ? undefined : cleaned;
  },
  z
    .string()
    .regex(
      CLIENT_CODE_REGEX,
      'Client code must be 2-40 characters using A-Z, 0-9, hyphens, or underscores'
    )
    .optional()
);

export const clientTypeSchema = z.enum(['INDIVIDUAL', 'BUSINESS']);
export const clientStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);

export const createClientSchema = z
  .object({
    clientCode: optionalClientCodeSchema,
    name: requiredNameSchema,
    mobile: requiredMobileSchema,
    alternateMobile: optionalMobileSchema,
    email: optionalEmailSchema,
    address: optionalTrimmedString(500, 'Address'),
    city: optionalTrimmedString(100, 'City'),
    state: optionalTrimmedString(100, 'State'),
    pincode: optionalPincodeSchema,
    panNumber: optionalPanSchema,
    gstin: optionalGstinSchema,
    clientType: clientTypeSchema.default('INDIVIDUAL'),
    notes: optionalTrimmedString(1000, 'Notes'),
  })
  .strict();

export const updateClientSchema = z
  .object({
    clientCode: optionalClientCodeSchema,
    name: requiredNameSchema.optional(),
    mobile: requiredMobileSchema.optional(),
    alternateMobile: optionalMobileSchema,
    email: optionalEmailSchema,
    address: optionalTrimmedString(500, 'Address'),
    city: optionalTrimmedString(100, 'City'),
    state: optionalTrimmedString(100, 'State'),
    pincode: optionalPincodeSchema,
    panNumber: optionalPanSchema,
    gstin: optionalGstinSchema,
    clientType: clientTypeSchema.optional(),
    notes: optionalTrimmedString(1000, 'Notes'),
  })
  .strict()
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one field must be provided for update',
  });

export const updateClientStatusSchema = z
  .object({
    status: clientStatusSchema,
  })
  .strict();

export const clientIdParamSchema = z
  .object({
    id: z.string().trim().min(1, 'Client ID is required').max(64),
  })
  .strict();

export const listClientsQuerySchema = z.object({
  page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'Limit must be at least 1')
    .max(100, 'Limit must not exceed 100')
    .default(20),
  search: z.preprocess(
    (val) => {
      if (typeof val !== 'string') return undefined;
      const trimmed = val.trim();
      return trimmed.length === 0 ? undefined : trimmed;
    },
    z.string().max(100, 'Search query is too long').optional()
  ),
  status: clientStatusSchema.optional(),
  clientType: clientTypeSchema.optional(),
});

export type CreateClientInput = z.infer<typeof createClientSchema>;
export type UpdateClientInput = z.infer<typeof updateClientSchema>;
export type UpdateClientStatusInput = z.infer<typeof updateClientStatusSchema>;
export type ListClientsQuery = z.infer<typeof listClientsQuerySchema>;
