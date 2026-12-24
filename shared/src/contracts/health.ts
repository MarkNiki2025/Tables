import { z } from 'zod';

export const healthResponseSchema = z.strictObject({
  server: z.literal('up'),
  database: z.enum(['up', 'down']),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
