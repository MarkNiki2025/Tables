export class SheetQueue {
  private readonly lastInLine = new Map<string, Promise<unknown>>();

  async run<Result>(sheetId: string, work: () => Promise<Result>): Promise<Result> {
    const previous = this.lastInLine.get(sheetId) ?? Promise.resolve();
    const current = previous.then(work, work);
    this.lastInLine.set(sheetId, current);

    try {
      return await current;
    } finally {
      if (this.lastInLine.get(sheetId) === current) this.lastInLine.delete(sheetId);
    }
  }
}
