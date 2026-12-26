import { z } from 'zod';
import { localeSchema, userSchema } from './user.js';

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const NAME_MAX_LENGTH = 80;

export const emailInputSchema = z.string().trim().toLowerCase().pipe(z.email());

export const registerRequestSchema = z.strictObject({
  email: emailInputSchema,
  password: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
  name: z.string().trim().min(1).max(NAME_MAX_LENGTH),
  locale: localeSchema,
});

export const loginRequestSchema = z.strictObject({
  email: emailInputSchema,
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});

export const authResponseSchema = z.strictObject({
  accessToken: z.string().min(1),
  expiresIn: z.int().positive(),
  user: userSchema,
});

export type RegisterRequest = z.infer<typeof registerRequestSchema>;
export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type AuthResponse = z.infer<typeof authResponseSchema>;
