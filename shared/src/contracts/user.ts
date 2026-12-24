import { z } from 'zod';

export const localeSchema = z.enum(['uk', 'en']);

export const userSchema = z.strictObject({
  id: z.uuid(),
  email: z.email(),
  name: z.string(),
  locale: localeSchema,
});

export const updateProfileRequestSchema = z.strictObject({
  locale: localeSchema,
});

export type Locale = z.infer<typeof localeSchema>;
export type User = z.infer<typeof userSchema>;
export type UpdateProfileRequest = z.infer<typeof updateProfileRequestSchema>;
