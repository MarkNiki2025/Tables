import type { LoggedOperation, Participant, Selection, SheetRole } from '@gridly/shared/contracts';
import type { LiveConnection, LiveEvents } from '@entities/sheet/connection/liveConnection';

export const OWN_PARTICIPANT_ID = '9a1f6c2e-3b7d-4e8a-9c5f-1d2e3f4a5b6c';

export interface FakeLive extends LiveConnection {
  readonly isOpen: boolean;
  join: (version: number, participantId?: string) => void;
  showPresence: (participants: Participant[]) => void;
  readonly selections: (Selection | null)[];
  push: (operation: LoggedOperation) => void;
  lose: () => void;
  closeSheet: () => void;
  changeRole: (role: SheetRole) => void;
}

export function createFakeLive(): FakeLive {
  let events: LiveEvents | null = null;
  const selections: (Selection | null)[] = [];

  return {
    selections,
    select: (selection) => selections.push(selection),
    open(opened) {
      events = opened;
    },
    close() {
      events = null;
    },
    get isOpen() {
      return events !== null;
    },
    join: (version, participantId = OWN_PARTICIPANT_ID) => events?.joined(version, participantId),
    showPresence: (participants) => events?.presence(participants),
    push: (operation) => events?.operation(operation),
    lose: () => events?.lost(),
    closeSheet: () => events?.closed(),
    changeRole: (role) => events?.role(role),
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
