import type { CellContent, SheetRole } from '@gridly/shared/contracts';
import { AccessService } from '#internal/access/access.service.js';
import { OperationsService } from '#api/operations/operations.service.js';
import { RealtimeService } from '#api/realtime/realtime.service.js';
import type { PrismaService } from '#infra/prisma/prisma.service.js';

interface TestSheet {
  id: string;
  name: string;
  owner: string;
  guest: { email: string; role: SheetRole };
  operationId: string;
  cells: CellContent[];
}

export const TEST_SHEETS: TestSheet[] = [
  {
    id: '43a4a842-0f8c-4dce-886a-780a2e03746f',
    name: 'Бюджет Олени',
    owner: 'olena@example.com',
    guest: { email: 'taras@example.com', role: 'EDITOR' },
    operationId: 'c3b6c170-3fbd-454e-926f-980c13349ec9',
    cells: toCells([
      ['Стаття', 'Сума'],
      ['Оренда', '12000'],
      ['Продукти', '6500'],
    ]),
  },
  {
    id: '14c6142b-40ad-401c-acf3-2ae6dd571e10',
    name: "Taras's plan",
    owner: 'taras@example.com',
    guest: { email: 'olena@example.com', role: 'VIEWER' },
    operationId: 'ec7eabc6-9a13-4c4d-8d70-09b50b1b5bc8',
    cells: toCells([
      ['Task', 'Status'],
      ['Book tickets', 'Done'],
      ['Pack the bag', 'Planned'],
    ]),
  },
];

export async function seedSheets(prisma: PrismaService): Promise<void> {
  const access = new AccessService(prisma);
  const operations = new OperationsService(prisma, access, new RealtimeService(prisma, access));

  for (const { id, name, owner, guest, operationId, cells } of TEST_SHEETS) {
    const author = await prisma.user.findUniqueOrThrow({ where: { email: owner } });
    const create = [
      { role: 'OWNER' as const, user: { connect: { email: owner } } },
      { role: guest.role, user: { connect: { email: guest.email } } },
    ];
    await prisma.sheet.upsert({
      where: { id },
      create: { id, name, members: { create } },
      update: { name, members: { deleteMany: {}, create } },
    });
    await operations.apply(
      id,
      author.id,
      {
        operationId,
        baseVersion: 0,
        addressedAt: 0,
        change: { type: 'SET_CONTENT', cells },
      },
      new AbortController().signal,
    );
  }
}

function toCells(rows: string[][]): CellContent[] {
  return rows.flatMap((contents, row) =>
    contents.map((content, column) => ({ row, column, content })),
  );
}
