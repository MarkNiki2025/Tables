export interface CalculationStep<Item> {
  items: Item[];
  isCycle: boolean;
}

interface Visit<Item> {
  item: Item;
  order: number;
  earliestReachable: number;
  isUnfinished: boolean;
  usesItself: boolean;
  sources: Iterator<Item>;
}

export function* calculationOrder<Item>(
  items: Iterable<Item>,
  sourcesOf: (item: Item) => Iterable<Item>,
): Generator<CalculationStep<Item>> {
  const visits = new Map<Item, Visit<Item>>();
  const path: Visit<Item>[] = [];
  const unfinished: Visit<Item>[] = [];

  const visit = (item: Item) => {
    const started: Visit<Item> = {
      item,
      order: visits.size,
      earliestReachable: visits.size,
      isUnfinished: true,
      usesItself: false,
      sources: sourcesOf(item)[Symbol.iterator](),
    };
    visits.set(item, started);
    path.push(started);
    unfinished.push(started);
  };

  for (const item of items) {
    if (!visits.has(item)) visit(item);

    for (let current = path.at(-1); current; current = path.at(-1)) {
      const source = current.sources.next();

      if (!source.done) {
        const seen = visits.get(source.value);
        if (!seen) visit(source.value);
        else if (seen.isUnfinished) reach(current, seen.order);
        if (seen === current) current.usesItself = true;
        continue;
      }

      path.pop();
      const user = path.at(-1);
      if (user) reach(user, current.earliestReachable);
      if (current.earliestReachable === current.order) yield finish(current, unfinished);
    }
  }
}

function reach<Item>(visit: Visit<Item>, order: number): void {
  visit.earliestReachable = Math.min(visit.earliestReachable, order);
}

function finish<Item>(first: Visit<Item>, unfinished: Visit<Item>[]): CalculationStep<Item> {
  const finished = unfinished.splice(unfinished.lastIndexOf(first));
  for (const visit of finished) visit.isUnfinished = false;
  return {
    items: finished.map(({ item }) => item),
    isCycle: finished.length > 1 || first.usesItself,
  };
}
