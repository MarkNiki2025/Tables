import type { FormulaProblem } from '@gridly/shared/formula';

export type EditorMode = 'typing' | 'changing';
export type EditorPlace = 'cell' | 'bar';

export interface OpenEditor {
  row: number;
  column: number;
  draft: string;
  openedDraft: string;
  openedAt: number;
  mode: EditorMode;
  place: EditorPlace;
  problem: FormulaProblem | null;
}

export interface CellEditor {
  subscribe: (listener: () => void) => () => void;
  current: () => OpenEditor | null;
  isEditing: (row: number, column: number) => boolean;
  open: (editor: Omit<OpenEditor, 'problem'>) => void;
  update: (
    changes: Partial<
      Pick<OpenEditor, 'row' | 'column' | 'draft' | 'openedDraft' | 'problem' | 'place'>
    >,
  ) => void;
  close: () => void;
}

export function createCellEditor(): CellEditor {
  const listeners = new Set<() => void>();
  let editor: OpenEditor | null = null;

  function change(next: OpenEditor | null) {
    editor = next;
    for (const listener of listeners) listener();
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    current: () => editor,
    isEditing: (row, column) => editor?.row === row && editor.column === column,
    open: (opened) => change({ ...opened, problem: null }),
    update(changes) {
      if (editor) change({ ...editor, ...changes });
    },
    close: () => change(null),
  };
}
