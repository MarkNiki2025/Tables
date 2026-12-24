import { z } from 'zod';

/** Response of `GET /api/health`: 200 when the database is up, 503 when it is down. */
export const healthResponseSchema = z.strictObject({
  server: z.literal('up'),
  database: z.enum(['up', 'down']),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
