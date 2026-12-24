import { registerRequestSchema, type RegisterRequest } from '@gridly/shared/contracts';
import type { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { hashPassword } from '../src/api/auth/utils/password.js';

export const TEST_ACCOUNTS: RegisterRequest[] = [
  { email: 'olena@example.com', password: 'gridly-olena', name: 'Олена', locale: 'uk' },
  { email: 'taras@example.com', password: 'gridly-taras', name: 'Taras', locale: 'en' },
];

export async function seedUsers(prisma: PrismaService): Promise<void> {
  for (const account of TEST_ACCOUNTS) {
    const { password, email, ...profile } = registerRequestSchema.parse(account);
    const data = { ...profile, passwordHash: await hashPassword(password) };
    await prisma.user.upsert({ where: { email }, create: { email, ...data }, update: data });
  }
}
