import type {
  OperationRequest,
  OperationResult,
  SheetContent,
  SheetRole,
} from '@gridly/shared/contracts';
import type { CalculatedCell, CellValue } from '@gridly/shared/calc';
import { grownRowCount } from '@gridly/shared/document';
import { errorCodeOf } from '@entities/http';
import type { Calculation, CalculationRequest } from './calculation';

type FailureCode = ReturnType<typeof errorCodeOf>;

export interface SheetHeader {
  id: string;
  name: string;
  role: SheetRole;
  rowCount: number;
}

export interface SheetView {
  header: SheetHeader | null;
  loadError: FailureCode | null;
  pending: number;
  offline: boolean;
  error: FailureCode | null;
  calculationStopped: boolean;
}

export interface Conflict {
  row: number;
  column: number;
  yourContent: string;
  changedBy: string;
}

export interface OpenSheetDependencies {
  load: () => Promise<SheetContent>;
  send: (operation: OperationRequest) => Promise<OperationResult>;
  onConflict: (conflict: Conflict) => void;
  calculation: Calculation;
  retryDelayMs: number;
}

export interface OpenSheet {
  subscribe: (listener: () => void) => () => void;
  getView: () => SheetView;
  getCell: (row: number, column: number) => string;
  getValue: (row: number, column: number) => CellValue | undefined;
  start: () => Promise<void>;
  edit: (row: number, column: number, content: string) => void;
  restore: (conflict: Conflict) => void;
  dispose: () => void;
}

interface QueuedEdit {
  operationId: string;
  baseVersion: number;
  row: number;
  column: number;
  content: string;
}

const keyOf = (row: number, column: number) => `${row}:${column}`;

function addressOf(key: string) {
  const [row = 0, column = 0] = key.split(':').map(Number);
  return { row, column };
}

function isSameCell(one: QueuedEdit, other: QueuedEdit): boolean {
  return one.row === other.row && one.column === other.column;
}

function setCell(cells: Map<string, string>, row: number, column: number, content: string) {
  if (content === '') cells.delete(keyOf(row, column));
  else cells.set(keyOf(row, column), content);
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createOpenSheet({
  load,
  send,
  onConflict,
  calculation,
  retryDelayMs,
}: OpenSheetDependencies): OpenSheet {
  const listeners = new Set<() => void>();
  let view: SheetView = {
    header: null,
    loadError: null,
    pending: 0,
    offline: false,
    error: null,
    calculationStopped: false,
  };
  let baseVersion = 0;
  let serverCells = new Map<string, string>();
  let cells = new Map<string, string>();
  let queue: QueuedEdit[] = [];
  const answeredVersions = new Map<string, number>();
  let needsReload = false;
  let draining = false;
  let stopped = false;
  let values = new Map<string, CellValue>();
  let calculatedContents = new Map<string, string>();
  let calculating = false;
  let calculateAgain = false;
  let editCount = 0;
  let openCount = 0;

  function publish(changes: Partial<SheetView> = {}) {
    view = { ...view, ...changes, pending: queue.length };
    for (const listener of listeners) listener();
  }

  function showQueuedEdits() {
    cells = new Map(serverCells);
    for (const { row, column, content } of queue) setCell(cells, row, column, content);
    void calculateChanges();
  }

  function forgetCalculation() {
    values = new Map();
    calculatedContents = new Map();
  }

  function changedContents(): CalculationRequest {
    const contents = [...cells]
      .filter(([key, content]) => calculatedContents.get(key) !== content)
      .map(([key, content]) => ({ ...addressOf(key), content }));
    for (const key of calculatedContents.keys()) {
      if (!cells.has(key)) contents.push({ ...addressOf(key), content: '' });
    }
    return { contents };
  }

  function rememberCalculation({ contents }: CalculationRequest, changed: CalculatedCell[]) {
    for (const { row, column, content } of contents) {
      const key = keyOf(row, column);
      if (content === '') {
        calculatedContents.delete(key);
        values.delete(key);
        continue;
      }
      calculatedContents.set(key, content);
      if (!values.has(key)) values.set(key, null);
    }
    for (const { row, column, value } of changed) {
      if (calculatedContents.has(keyOf(row, column))) values.set(keyOf(row, column), value);
    }
  }

  async function calculateOnce() {
    if (view.header === null || view.calculationStopped) return;
    const request = changedContents();
    if (request.contents.length === 0) return;
    const editsBefore = editCount;
    const openedBefore = openCount;
    const answer = await calculation.calculate(request);
    if (stopped || openCount !== openedBefore) return;
    if (!answer.stopped) {
      rememberCalculation(request, answer.values);
      publish();
      return;
    }
    forgetCalculation();
    if (editCount !== editsBefore) calculateAgain = true;
    else publish({ calculationStopped: true });
  }

  async function calculateChanges() {
    if (calculating) {
      calculateAgain = true;
      return;
    }
    calculating = true;
    try {
      do {
        calculateAgain = false;
        await calculateOnce();
      } while (calculateAgain && !stopped);
    } finally {
      calculating = false;
    }
  }

  async function reload() {
    const sheet = await load();
    baseVersion = sheet.version;
    serverCells = new Map(
      sheet.cells.map(({ row, column, content }) => [keyOf(row, column), content]),
    );
    needsReload = false;
    answeredVersions.clear();
    showQueuedEdits();
    publish({
      header: {
        id: sheet.id,
        name: sheet.name,
        role: sheet.role,
        rowCount: grownRowCount(
          sheet.rowCount,
          queue.map(({ row }) => row),
        ),
      },
      loadError: null,
    });
    void calculateChanges();
  }

  function applyResult(edit: QueuedEdit, result: OperationResult) {
    const rejected = result.rejected.find(
      ({ row, column }) => row === edit.row && column === edit.column,
    );
    setCell(serverCells, edit.row, edit.column, rejected ? rejected.content : edit.content);
    const missedChanges = result.rejected.length > 0 || result.version > edit.baseVersion + 1;
    if (missedChanges) needsReload = true;
    else baseVersion = result.version;
    answeredVersions.set(keyOf(edit.row, edit.column), result.version);
    if (!rejected) {
      queue = queue.map((waiting) =>
        !missedChanges || isSameCell(waiting, edit)
          ? { ...waiting, baseVersion: result.version }
          : waiting,
      );
    }
    showQueuedEdits();
    if (rejected) {
      onConflict({
        row: edit.row,
        column: edit.column,
        yourContent: edit.content,
        changedBy: rejected.changedBy,
      });
    }
  }

  async function sendFirstEdit() {
    const [edit] = queue;
    if (!edit) return;
    const result = await send({
      operationId: edit.operationId,
      baseVersion: edit.baseVersion,
      change: {
        type: 'SET_CONTENT',
        cells: [{ row: edit.row, column: edit.column, content: edit.content }],
      },
    });
    queue = queue.slice(1);
    applyResult(edit, result);
  }

  async function drain() {
    if (draining) return;
    draining = true;
    try {
      while ((queue.length > 0 || needsReload) && !stopped) {
        const reloading = needsReload;
        try {
          if (reloading) {
            await reload();
            publish({ offline: false });
          } else {
            await sendFirstEdit();
            publish({ offline: false, error: null });
          }
        } catch (failure) {
          const code = errorCodeOf(failure);
          if (code === 'SERVER_UNAVAILABLE') {
            publish({ offline: true });
            await pause(retryDelayMs);
            continue;
          }
          queue = reloading ? [] : queue.slice(1);
          needsReload = true;
          showQueuedEdits();
          publish({ offline: false, error: code });
          if (reloading) return;
        }
      }
    } finally {
      draining = false;
    }
  }

  function edit(row: number, column: number, content: string) {
    const { header } = view;
    if (header === null || header.role === 'VIEWER') return;
    editCount++;
    if (view.calculationStopped) view = { ...view, calculationStopped: false };
    if (row >= header.rowCount) {
      view = { ...view, header: { ...header, rowCount: grownRowCount(header.rowCount, [row]) } };
    }
    const seenVersion = Math.max(baseVersion, answeredVersions.get(keyOf(row, column)) ?? 0);
    queue = [
      ...queue,
      { operationId: crypto.randomUUID(), baseVersion: seenVersion, row, column, content },
    ];
    showQueuedEdits();
    publish();
    void drain();
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getView: () => view,
    getCell: (row, column) => cells.get(keyOf(row, column)) ?? '',
    getValue: (row, column) => values.get(keyOf(row, column)),
    async start() {
      stopped = false;
      openCount++;
      try {
        await reload();
      } catch (failure) {
        publish({ loadError: errorCodeOf(failure) });
      }
      void drain();
    },
    edit,
    restore: ({ row, column, yourContent }) => edit(row, column, yourContent),
    dispose() {
      stopped = true;
      calculation.dispose();
      calculatedContents = new Map();
    },
  };
}
