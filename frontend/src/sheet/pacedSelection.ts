import type { Selection } from '@gridly/shared/contracts';

export interface PacedSelection {
  set: (selection: Selection | null) => void;
  sendLatest: () => void;
  stop: () => void;
}

export function createPacedSelection(
  send: (selection: Selection | null) => void,
  canSend: () => boolean,
  intervalMs: number,
): PacedSelection {
  let latest: Selection | null = null;
  let sent: Selection | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function sendNow() {
    sent = latest;
    send(latest);
    timer = setTimeout(sendIfChanged, intervalMs);
  }

  function sendIfChanged() {
    timer = undefined;
    if (latest !== sent && canSend()) sendNow();
  }

  return {
    set(selection) {
      latest = selection;
      if (timer === undefined && canSend()) sendNow();
    },
    sendLatest() {
      clearTimeout(timer);
      timer = undefined;
      if (latest !== null && canSend()) sendNow();
    },
    stop() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
