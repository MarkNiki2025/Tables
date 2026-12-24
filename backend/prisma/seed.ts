import { parseEnv } from '../src/infra/config/env.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { seedUsers, TEST_ACCOUNTS } from './seed-users.js';

const env = parseEnv(process.env);
if (env.NODE_ENV === 'production') {
  throw new Error('Test accounts have known passwords and must not be created in production.');
}

const prisma = new PrismaService(env.DATABASE_URL);
try {
  await seedUsers(prisma);
  console.log(`Seeded: ${TEST_ACCOUNTS.map((account) => account.email).join(', ')}`);
} finally {
  await prisma.$disconnect();
}
