import type { SheetRole } from '@gridly/shared/contracts';
import type { PrismaService } from '#infra/prisma/prisma.service.js';

interface TestSheet {
  id: string;
  name: string;
  members: { email: string; role: SheetRole }[];
}

const TEST_SHEETS: TestSheet[] = [
  {
    id: '43a4a842-0f8c-4dce-886a-780a2e03746f',
    name: 'Бюджет Олени',
    members: [
      { email: 'olena@example.com', role: 'OWNER' },
      { email: 'taras@example.com', role: 'EDITOR' },
    ],
  },
  {
    id: '14c6142b-40ad-401c-acf3-2ae6dd571e10',
    name: "Taras's plan",
    members: [
      { email: 'taras@example.com', role: 'OWNER' },
      { email: 'olena@example.com', role: 'VIEWER' },
    ],
  },
];

export async function seedSheets(prisma: PrismaService): Promise<void> {
  for (const { id, name, members } of TEST_SHEETS) {
    const create = members.map(({ email, role }) => ({ role, user: { connect: { email } } }));
    await prisma.sheet.upsert({
      where: { id },
      create: { id, name, members: { create } },
      update: { name, members: { deleteMany: {}, create } },
    });
  }
}
