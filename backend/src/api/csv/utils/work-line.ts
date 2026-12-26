export class WorkLine {
  private readonly waiting: (() => void)[] = [];
  private running = 0;

  constructor(private readonly places: number) {}

  async run<Result>(work: () => Promise<Result>, signal: AbortSignal): Promise<Result> {
    await this.takePlace(signal);
    try {
      return await work();
    } finally {
      this.givePlaceToNext();
    }
  }

  private async takePlace(signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    if (this.running < this.places) {
      this.running += 1;
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const start = () => {
        signal.removeEventListener('abort', leave);
        resolve();
      };
      const leave = () => {
        this.waiting.splice(this.waiting.indexOf(start), 1);
        reject(signal.reason as Error);
      };
      signal.addEventListener('abort', leave, { once: true });
      this.waiting.push(start);
    });
  }

  private givePlaceToNext(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.running -= 1;
  }
}
