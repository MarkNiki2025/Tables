import type { AcceptedOperation } from '@gridly/shared/contracts';
import type { LiveConnection, LiveEvents } from '@/sheet/liveConnection';

export interface FakeLive extends LiveConnection {
  readonly isOpen: boolean;
  join: (version: number) => void;
  push: (operation: AcceptedOperation) => void;
  lose: () => void;
  closeSheet: () => void;
}

export function createFakeLive(): FakeLive {
  let events: LiveEvents | null = null;

  return {
    open(opened) {
      events = opened;
    },
    close() {
      events = null;
    },
    get isOpen() {
      return events !== null;
    },
    join: (version) => events?.joined(version),
    push: (operation) => events?.operation(operation),
    lose: () => events?.lost(),
    closeSheet: () => events?.closed(),
  };
}

let latest: FakeLive | null = null;

export function rememberFakeLive(live: FakeLive): FakeLive {
  latest = live;
  return live;
}

export function latestFakeLive(): FakeLive {
  if (!latest) throw new Error('No live connection was opened');
  return latest;
}
