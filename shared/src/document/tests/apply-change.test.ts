import { describe, expect, it } from 'vitest';
import type { RequestedChange } from '../../contracts/operation.js';
import { applyChange, type SheetRows } from '../apply-change.js';

const set = (...cells: RequestedChange['cells']) => ({
  type: 'SET_CONTENT' as const,
  cells,
});

const noFormats = { acceptedFormats: [], previousFormats: [], rejectedFormats: [] };

const rows: SheetRows = new Map([
  [
    0,
    {
      '0': { content: 'Rent', contentVersion: 2 },
      '1': { content: '500', contentVersion: 6 },
    },
  ],
]);

describe('applyChange', () => {
  it('writes a cell of a row that does not exist yet', () => {
    const cell = { row: 4, column: 2, content: 'Food' };

    expect(applyChange(new Map(), set(cell), { baseVersion: 0, version: 1 })).toEqual({
      changedRows: new Map([[4, { '2': { content: 'Food', contentVersion: 1 } }]]),
      accepted: [cell],
      previous: [{ row: 4, column: 2, content: '' }],
      rejected: [],
      ...noFormats,
    });
  });

  it('keeps the other cells of a changed row and leaves the given rows untouched', () => {
    const { changedRows, previous } = applyChange(
      rows,
      set({ row: 0, column: 0, content: 'Loan' }),
      { baseVersion: 6, version: 7 },
    );

    expect(changedRows.get(0)).toEqual({
      '0': { content: 'Loan', contentVersion: 7 },
      '1': { content: '500', contentVersion: 6 },
    });
    expect(previous).toEqual([{ row: 0, column: 0, content: 'Rent' }]);
    expect(rows.get(0)?.['0']).toEqual({ content: 'Rent', contentVersion: 2 });
  });

  it('accepts a cell last changed exactly at the base version', () => {
    const result = applyChange(rows, set({ row: 0, column: 1, content: '700' }), {
      baseVersion: 6,
      version: 7,
    });

    expect(result.rejected).toEqual([]);
  });

  it('rejects only the cells changed after the base version', () => {
    const fresh = { row: 0, column: 0, content: 'Loan' };
    const stale = { row: 0, column: 1, content: '700' };

    const result = applyChange(rows, set(fresh, stale), { baseVersion: 5, version: 7 });

    expect(result.accepted).toEqual([fresh]);
    expect(result.rejected).toEqual([{ row: 0, column: 1, content: '500', contentVersion: 6 }]);
    expect(result.changedRows.get(0)?.['1']).toEqual({ content: '500', contentVersion: 6 });
  });

  it('changes no rows when every cell is rejected', () => {
    const result = applyChange(rows, set({ row: 0, column: 1, content: '700' }), {
      baseVersion: 5,
      version: 7,
    });

    expect(result.changedRows.size).toBe(0);
    expect(result.accepted).toEqual([]);
    expect(result.previous).toEqual([]);
  });

  it('remembers when a cell was cleared, so a late edit of it is a conflict', () => {
    const cleared = applyChange(rows, set({ row: 0, column: 1, content: '' }), {
      baseVersion: 6,
      version: 7,
    });

    const late = applyChange(cleared.changedRows, set({ row: 0, column: 1, content: '700' }), {
      baseVersion: 6,
      version: 8,
    });

    expect(late.rejected).toEqual([{ row: 0, column: 1, content: '', contentVersion: 7 }]);
  });

  it('changes several rows in one version', () => {
    const { changedRows } = applyChange(
      rows,
      set({ row: 0, column: 3, content: 'a' }, { row: 9, column: 3, content: 'b' }),
      { baseVersion: 6, version: 7 },
    );

    expect([...changedRows.keys()]).toEqual([0, 9]);
    expect(changedRows.get(9)).toEqual({ '3': { content: 'b', contentVersion: 7 } });
  });

  it('checks a cell against its own base version instead of the common one', () => {
    const own = { row: 0, column: 1, content: '700', baseVersion: 6 };
    const stale = { row: 0, column: 0, content: 'Loan', baseVersion: 1 };

    const result = applyChange(rows, set(own, stale), { baseVersion: 3, version: 7 });

    expect(result.accepted).toEqual([{ row: 0, column: 1, content: '700' }]);
    expect(result.rejected).toEqual([{ row: 0, column: 0, content: 'Rent', contentVersion: 2 }]);
  });

  it('saves all cells or none when asked to', () => {
    const fresh = { row: 0, column: 0, content: '' };
    const stale = { row: 0, column: 1, content: 'Rent' };
    const conditions = { version: 7, allOrNothing: true };

    expect(applyChange(rows, set(fresh, stale), { ...conditions, baseVersion: 5 })).toEqual({
      ...noFormats,
      changedRows: new Map(),
      accepted: [],
      previous: [],
      rejected: [{ row: 0, column: 1, content: '500', contentVersion: 6 }],
    });
    expect(
      applyChange(rows, set(fresh, stale), { ...conditions, baseVersion: 6 }).accepted,
    ).toEqual([fresh, stale]);
  });

  it('checks content and format for conflicts separately and keeps the untouched half', () => {
    const position = { row: 0, column: 1 };
    const change: RequestedChange = {
      type: 'SET_CONTENT',
      cells: [{ ...position, content: '900' }],
      formats: [{ ...position, format: { bold: true } }],
    };

    const applied = applyChange(rows, change, { baseVersion: 5, version: 7 });

    expect(applied.rejected).toEqual([{ ...position, content: '500', contentVersion: 6 }]);
    expect(applied.acceptedFormats).toEqual([{ ...position, format: { bold: true } }]);
    expect(applied.changedRows.get(0)?.['1']).toEqual({
      content: '500',
      contentVersion: 6,
      format: { bold: true },
      formatVersion: 7,
    });

    const edited = applyChange(applied.changedRows, set({ ...position, content: '900' }), {
      baseVersion: 6,
      version: 8,
    });
    expect(edited.changedRows.get(0)?.['1']?.format).toEqual({ bold: true });
  });
});
