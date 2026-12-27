import type { Participant } from '@gridly/shared/contracts';
import { describe, expect, it } from 'vitest';
import { createPresence } from '@entities/sheet/connection/presence';

const ME = 'a0000000-0000-4000-8000-000000000000';

function person(
  id: string,
  name: string,
  from: [number, number] | null,
  to: [number, number] | null = from,
): Participant {
  return {
    id,
    name,
    color: Number(id.at(0)),
    selection:
      from && to
        ? { from: { row: from[0], column: from[1] }, to: { row: to[0], column: to[1] } }
        : null,
  };
}

const taras = (from: [number, number] | null, to?: [number, number] | null) =>
  person('2c000000-0000-4000-8000-000000000000', 'Taras', from, to);
const mykola = (from: [number, number] | null, to?: [number, number] | null) =>
  person('5d000000-0000-4000-8000-000000000000', 'Mykola', from, to);

function presenceWith(...others: Participant[]) {
  const presence = createPresence();
  presence.setOwnId(ME);
  presence.update([person(ME, 'Olena', [0, 0]), ...others]);
  return presence;
}

function edgesAt(presence: ReturnType<typeof createPresence>, row: number, column: number) {
  return presence.cursorsAt(row, column).map(({ participant, edges, labelled }) => ({
    name: participant.name,
    edges,
    labelled,
  }));
}

describe('presence', () => {
  it('marks every cell inside another person’s range with its outer edges', () => {
    const presence = presenceWith(taras([1, 1], [4, 3]));

    expect(edgesAt(presence, 1, 1)).toEqual([{ name: 'Taras', edges: 'tl', labelled: true }]);
    expect(edgesAt(presence, 1, 3)).toEqual([{ name: 'Taras', edges: 'tr', labelled: false }]);
    expect(edgesAt(presence, 2, 2)).toEqual([{ name: 'Taras', edges: '', labelled: false }]);
    expect(edgesAt(presence, 4, 3)).toEqual([{ name: 'Taras', edges: 'rb', labelled: false }]);
    expect(edgesAt(presence, 0, 1)).toEqual([]);
    expect(edgesAt(presence, 5, 3)).toEqual([]);
    expect(edgesAt(presence, 2, 4)).toEqual([]);
  });

  it('draws a single cell with all four edges and the name', () => {
    const presence = presenceWith(taras([2499, 2]));

    expect(edgesAt(presence, 2499, 2)).toEqual([{ name: 'Taras', edges: 'trbl', labelled: true }]);
  });

  it('leaves out its own selection and people without one', () => {
    const presence = presenceWith(taras(null));

    expect(edgesAt(presence, 0, 0)).toEqual([]);
    expect(presence.getOthers().map(({ name }) => name)).toEqual(['Taras']);
  });

  it('shows everyone whose ranges overlap in a cell', () => {
    const presence = presenceWith(taras([0, 0], [3, 3]), mykola([2, 2], [5, 5]));

    expect(edgesAt(presence, 2, 2)).toEqual([
      { name: 'Taras', edges: '', labelled: false },
      { name: 'Mykola', edges: 'tl', labelled: true },
    ]);
    expect(edgesAt(presence, 4, 4)).toEqual([{ name: 'Mykola', edges: '', labelled: false }]);
  });

  it('covers a whole sheet without a key per cell', () => {
    const presence = presenceWith(taras([0, 0], [99_999, 25]));

    expect(edgesAt(presence, 50_000, 12)).toEqual([{ name: 'Taras', edges: '', labelled: false }]);
    expect(edgesAt(presence, 99_999, 25)).toEqual([
      { name: 'Taras', edges: 'rb', labelled: false },
    ]);
  });

  it('keeps a cell’s marks the same object while they do not change', () => {
    const presence = presenceWith(taras([1, 1], [4, 3]), mykola([10, 0]));
    const inside = presence.cursorsAt(2, 2);
    const edge = presence.cursorsAt(4, 3);

    presence.update([taras([1, 1], [4, 3]), mykola([11, 0])]);
    expect(presence.cursorsAt(2, 2)).toBe(inside);

    presence.update([taras([1, 1], [3, 3]), mykola([11, 0])]);
    expect(presence.cursorsAt(2, 2)).toBe(inside);
    expect(presence.cursorsAt(4, 3)).not.toBe(edge);
    expect(edgesAt(presence, 4, 3)).toEqual([]);
  });

  it('removes the marks of a person who leaves', () => {
    const presence = presenceWith(taras([1, 1], [4, 3]));

    presence.update([person(ME, 'Olena', [0, 0])]);

    expect(edgesAt(presence, 1, 1)).toEqual([]);
    expect(presence.getOthers()).toEqual([]);
  });
});
