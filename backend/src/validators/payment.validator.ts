import { z } from 'zod';
import {
  MAX_PAYMENT_AMOUNT_INR,
  paiseToDecimalString,
  parseMoneyInputToPaise,
} from '../utils/money';
import { parseCalendarDate } from './gst.validator';

export const PAYMENT_METHOD_VALUES = [
  'CASH',
  'UPI',
  'BANK_TRANSFER',
  'CHEQUE',
  'OTHER',
] as const;

export const PAYMENT_STATUS_VALUES = ['ACTIVE', 'VOIDED'] as const;

export const paymentMethodSchema = z.enum(PAYMENT_METHOD_VALUES);
export const paymentStatusSchema = z.enum(PAYMENT_STATUS_VALUES);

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

const requiredDateSchema = z.preprocess(
  (val) => {
    if (val instanceof Date) return val;
    if (typeof val !== 'string') return val;
    return parseCalendarDate(val) ?? val;
  },
  z.date({ error: 'Enter a valid payment date (YYYY-MM-DD)' })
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

function positiveMoneySchema(label: string) {
  return z
    .unknown()
    .transform((val, ctx) => {
      const paise = parseMoneyInputToPaise(val, { allowZero: false });
      if (paise === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label} must be a valid amount greater than 0 and up to ₹${MAX_PAYMENT_AMOUNT_INR.toLocaleString('en-IN')} with at most 2 decimal places`,
        });
        return z.NEVER;
      }
      return {
        paise,
        decimalString: paiseToDecimalString(paise),
      };
    });
}

function nonNegativeMoneySchema(label: string) {
  return z
    .unknown()
    .transform((val, ctx) => {
      const paise = parseMoneyInputToPaise(val, { allowZero: true });
      if (paise === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label} must be a non-negative amount up to ₹${MAX_PAYMENT_AMOUNT_INR.toLocaleString('en-IN')} with at most 2 decimal places`,
        });
        return z.NEVER;
      }
      return {
        paise,
        decimalString: paiseToDecimalString(paise),
      };
    });
}

export const paymentIdParamSchema = z
  .object({
    id: z.string().trim().min(1, 'Payment ID is required').max(64),
  })
  .strict();

export const paymentClientIdParamSchema = z
  .object({
    clientId: z.string().trim().min(1, 'Client ID is required').max(64),
  })
  .strict();

export const paymentServiceIdParamSchema = z
  .object({
    serviceId: z.string().trim().min(1, 'Service ID is required').max(64),
  })
  .strict();

export const paymentAllocationInputSchema = z
  .object({
    clientServiceId: z
      .string()
      .trim()
      .min(1, 'Service record is required')
      .max(64),
    allocatedAmount: positiveMoneySchema('Allocated amount'),
  })
  .strict();

export const createPaymentSchema = z
  .object({
    clientId: z.string().trim().min(1, 'Client is required').max(64),
    amount: positiveMoneySchema('Payment amount'),
    paymentMethod: paymentMethodSchema,
    receivedAt: requiredDateSchema,
    transactionReference: optionalTrimmedString(120, 'Transaction reference'),
    notes: optionalTrimmedString(1000, 'Notes'),
    allocations: z.array(paymentAllocationInputSchema).max(50).optional().default([]),
  })
  .strict()
  .superRefine((data, ctx) => {
    const seenServices = new Set<string>();
    let totalAllocatedPaise = 0;

    data.allocations.forEach((alloc, idx) => {
      if (seenServices.has(alloc.clientServiceId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['allocations', idx, 'clientServiceId'],
          message: 'Duplicate service allocation in the same payment is not allowed',
        });
      }
      seenServices.add(alloc.clientServiceId);
      totalAllocatedPaise += alloc.allocatedAmount.paise;
    });

    if (totalAllocatedPaise > data.amount.paise) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['allocations'],
        message: 'Total allocated amount cannot exceed the payment amount',
      });
    }
  });

export const voidPaymentSchema = z
  .object({
    voidReason: z
      .string()
      .trim()
      .min(3, 'Void reason must be at least 3 characters')
      .max(500, 'Void reason must not exceed 500 characters'),
  })
  .strict();

export const updateServiceFeeSchema = z
  .object({
    agreedFeeAmount: nonNegativeMoneySchema('Agreed fee amount'),
    notes: optionalTrimmedString(500, 'Fee change notes'),
  })
  .strict();

export const listPaymentsQuerySchema = z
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
    clientId: z.string().trim().min(1).max(64).optional(),
    paymentMethod: paymentMethodSchema.optional(),
    status: paymentStatusSchema.optional(),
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

export const paymentStatsQuerySchema = z
  .object({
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

export const outstandingClientsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.preprocess(
    (val) => {
      if (typeof val !== 'string') return undefined;
      const trimmed = val.trim();
      return trimmed.length === 0 ? undefined : trimmed;
    },
    z.string().max(100).optional()
  ),
});

export const recentPaymentsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export const clientPaymentHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: paymentStatusSchema.optional(),
});

export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
export type VoidPaymentInput = z.infer<typeof voidPaymentSchema>;
export type UpdateServiceFeeInput = z.infer<typeof updateServiceFeeSchema>;
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;
export type PaymentStatsQuery = z.infer<typeof paymentStatsQuerySchema>;
export type OutstandingClientsQuery = z.infer<typeof outstandingClientsQuerySchema>;
export type RecentPaymentsQuery = z.infer<typeof recentPaymentsQuerySchema>;
export type ClientPaymentHistoryQuery = z.infer<typeof clientPaymentHistoryQuerySchema>;
