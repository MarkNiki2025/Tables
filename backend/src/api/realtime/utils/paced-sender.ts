interface Pause {
  timer: NodeJS.Timeout;
  isRequested: boolean;
}

export class PacedSender {
  private readonly pauses = new Map<string, Pause>();

  constructor(
    private readonly intervalMs: number,
    private readonly send: (key: string) => void,
  ) {}

  request(key: string): void {
    const pause = this.pauses.get(key);
    if (pause) {
      pause.isRequested = true;
      return;
    }
    this.send(key);
    const timer = setTimeout(() => this.resume(key), this.intervalMs);
    this.pauses.set(key, { timer, isRequested: false });
  }

  stop(): void {
    for (const { timer } of this.pauses.values()) clearTimeout(timer);
    this.pauses.clear();
  }

  private resume(key: string): void {
    const isRequested = this.pauses.get(key)?.isRequested;
    this.pauses.delete(key);
    if (isRequested) this.request(key);
  }
}
