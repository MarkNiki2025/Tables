import type { SavedStructureChange, StructureChange } from '@gridly/shared/contracts';
import { carryStructureChange, UNDO_STRUCTURE_CHANGES_MAX } from '@gridly/shared/document';
import { ApiException } from '#common/filters/api.exception.js';
import type { Prisma } from '#generated/prisma/client.js';
import {
  readStructureLog,
  toSavedStructureChange,
  type LockedSheet,
  type LoggedLines,
} from './operation-log.js';

export async function readChangesSince(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  version: number,
): Promise<LoggedLines[]> {
  const limit = UNDO_STRUCTURE_CHANGES_MAX + 1;
  const range = { after: version, upTo: sheet.version };
  const changes = await readStructureLog(transaction, sheet.id, range, limit);
  if (changes.length === limit) throw new ApiException({ code: 'VERSION_TOO_FAR' });
  return withoutUndone(withoutRestored(changes, version));
}

export function carryLines(change: StructureChange, later: LoggedLines[]) {
  return carryStructureChange(change, later.map(toSavedStructureChange));
}

export function versionThatSplit(change: StructureChange, later: SavedStructureChange[]): number {
  let carried = change;
  for (const earlier of later) {
    const next = carryStructureChange(carried, [earlier]);
    if (typeof next === 'string') return earlier.version;
    carried = next;
  }
  throw new Error('No line was inserted inside the deleted ones');
}

function withoutRestored(changes: LoggedLines[], since: number): LoggedLines[] {
  const remaining: LoggedLines[] = [];
  let upTo = Infinity;
  for (const logged of changes.toReversed()) {
    const { version, change } = logged;
    if (version > upTo) continue;
    if (change.type === 'RESTORE' && change.version >= since) upTo = change.version;
    else remaining.push(logged);
  }
  return remaining.reverse();
}

function withoutUndone(changes: LoggedLines[]): LoggedLines[] {
  const remaining: LoggedLines[] = [];
  for (const logged of changes) {
    const isUndoOfLast =
      logged.change.undoes !== undefined && logged.change.undoes === remaining.at(-1)?.version;
    if (isUndoOfLast) remaining.pop();
    else remaining.push(logged);
  }
  return remaining;
}
