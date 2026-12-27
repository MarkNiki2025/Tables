export const UNDO_STEPS_MAX = 100;

export interface Action {
  operationId: string;
  version: number | null;
  allOrNothing: boolean;
  order: number;
  isUndo: boolean;
}

export type Direction = 'undo' | 'redo';

export interface UndoHistory {
  record: (operationId: string, allOrNothing: boolean) => void;
  step: (direction: Direction, operationId: string) => Action | undefined;
  accept: (operationId: string, version: number) => void;
  discard: (operationId: string) => void;
  canStep: (direction: Direction) => boolean;
}

export function createUndoHistory(): UndoHistory {
  const stacks: Record<Direction, Action[]> = { undo: [], redo: [] };
  const sent = new Map<string, Action>();
  let order = 0;

  function push(direction: Direction, action: Action) {
    stacks[direction] = [...stacks[direction], action].slice(-UNDO_STEPS_MAX);
    sent.set(action.operationId, action);
  }

  function actionOf(operationId: string, allOrNothing: boolean, isUndo: boolean): Action {
    return { operationId, version: null, allOrNothing, order: order++, isUndo };
  }

  return {
    record(operationId, allOrNothing) {
      push('undo', actionOf(operationId, allOrNothing, false));
    },
    step(direction, operationId) {
      const target = stacks[direction].pop();
      if (!target) return undefined;
      push(
        direction === 'undo' ? 'redo' : 'undo',
        actionOf(operationId, target.allOrNothing, true),
      );
      return target;
    },
    accept(operationId, version) {
      const action = sent.get(operationId);
      if (!action) return;
      action.version = version;
      if (action.isUndo) return;
      stacks.redo = stacks.redo.filter((undone) => undone.order > action.order);
    },
    discard(operationId) {
      const action = sent.get(operationId);
      if (!action) return;
      action.version = null;
      sent.delete(operationId);
      stacks.undo = stacks.undo.filter((other) => other !== action);
      stacks.redo = stacks.redo.filter((other) => other !== action);
    },
    canStep: (direction) => stacks[direction].length > 0,
  };
}
