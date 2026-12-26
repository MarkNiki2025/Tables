import { z } from 'zod';

const optionalSetting = z
  .string()
  .optional()
  .transform((value) => value || undefined);

const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  PORT: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().min(1).max(65535)),
  JWT_ACCESS_SECRET: z.string().min(32),
  TRUSTED_PROXY_HOPS: z.string().regex(/^\d+$/).transform(Number).default(0),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_URL: optionalSetting
    .pipe(z.url({ protocol: /^https?$/ }).default('http://localhost:5173'))
    .transform((url) => url.replace(/\/+$/, '')),
  SMTP_USER: optionalSetting,
  SMTP_PASS: optionalSetting,
  MAIL_FROM: optionalSetting,
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
