export class KeyedQueue {
  private readonly lastInLine = new Map<string, Promise<unknown>>();

  async run<Result>(key: string, work: () => Promise<Result>): Promise<Result> {
    const previous = this.lastInLine.get(key) ?? Promise.resolve();
    const current = previous.then(work, work);
    this.lastInLine.set(key, current);

    try {
      return await current;
    } finally {
      if (this.lastInLine.get(key) === current) this.lastInLine.delete(key);
    }
  }
}
