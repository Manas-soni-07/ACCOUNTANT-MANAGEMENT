import { z } from 'zod';
import { SubscriptionPlanCode } from '../generated/prisma';

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must not exceed 72 characters')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number');

export const registerOfficeSchema = z
  .object({
    officeName: z.string().trim().min(2, 'Office name must be at least 2 characters').max(150),
    officeEmail: z.string().trim().toLowerCase().email('Invalid office email address').max(255),
    officePhone: z
      .string()
      .trim()
      .min(6, 'Phone number is too short')
      .max(30, 'Phone number is too long')
      .optional(),
    officeAddress: z.string().trim().max(500).optional(),
    ownerName: z.string().trim().min(2, 'Owner name must be at least 2 characters').max(120),
    ownerEmail: z.string().trim().toLowerCase().email('Invalid owner email address').max(255),
    password: passwordSchema,
    planCode: z.nativeEnum(SubscriptionPlanCode).optional(),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Invalid email address').max(255),
    password: z.string().min(1, 'Password is required').max(72),
  })
  .strict();

export const refreshSchema = z
  .object({
    refreshToken: z.string().trim().min(20, 'Invalid refresh token').max(512),
  })
  .strict();

export const logoutSchema = z
  .object({
    refreshToken: z.string().trim().min(20, 'Invalid refresh token').max(512).optional(),
  })
  .strict();

export type RegisterOfficeInput = z.infer<typeof registerOfficeSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type LogoutInput = z.infer<typeof logoutSchema>;
