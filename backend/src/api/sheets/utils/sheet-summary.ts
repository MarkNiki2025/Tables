import type { SheetRole, SheetSummary } from '@gridly/shared/contracts';

export const SHEET_FIELDS = { id: true, name: true, updatedAt: true } as const;

export function toSummary(
  { id, name, updatedAt }: { id: string; name: string; updatedAt: Date },
  role: SheetRole,
): SheetSummary {
  return { id, name, role, updatedAt: updatedAt.toISOString() };
}
