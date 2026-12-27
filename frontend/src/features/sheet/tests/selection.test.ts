import { describe, expect, it } from 'vitest';
import { createSelection } from '@features/sheet/grid/selection';

describe('a selection after inserted and deleted lines', () => {
  it('grows with a row inserted inside it and keeps its active corner', () => {
    const selection = createSelection();
    selection.selectRange({ row: 6, column: 3 }, { row: 2, column: 1 });

    selection.follow({ type: 'INSERT_ROWS', at: 4, count: 2 }, 1000);

    expect(selection.range()).toEqual({ top: 2, left: 1, bottom: 8, right: 3 });
    expect(selection.active()).toEqual({ row: 8, column: 3 });
    expect(selection.corner()).toEqual({ row: 2, column: 1 });
  });

  it('selects the cell at the same place when all of it is deleted', () => {
    const selection = createSelection();
    selection.selectRange({ row: 4, column: 2 }, { row: 5, column: 3 });

    selection.follow({ type: 'DELETE_COLUMNS', at: 1, count: 4 }, 1000);

    expect(selection.range()).toEqual({ top: 4, left: 2, bottom: 4, right: 2 });
    expect(selection.active()).toEqual({ row: 4, column: 2 });
  });

  it('stays inside the sheet when its last rows are deleted', () => {
    const selection = createSelection();
    selection.select({ row: 999, column: 0 });

    selection.follow({ type: 'DELETE_ROWS', at: 999, count: 1 }, 1000);

    expect(selection.active()).toEqual({ row: 999, column: 0 });
  });

  it('drops a cut border whose cells were all deleted and moves one that survives', () => {
    const selection = createSelection();
    selection.setCut({ top: 1, left: 0, bottom: 1, right: 2 });

    selection.follow({ type: 'INSERT_COLUMNS', at: 0, count: 1 }, 1000);
    expect(selection.cutRange()).toEqual({ top: 1, left: 1, bottom: 1, right: 3 });

    selection.follow({ type: 'DELETE_ROWS', at: 1, count: 1 }, 1000);
    expect(selection.cutRange()).toBeNull();
  });
});
