import { localeSchema, type Locale } from '@gridly/shared/contracts';
import {
  parseFormula,
  toCanonicalContent,
  toLocalContent,
  type FormulaProblem,
} from '@gridly/shared/formula';
import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_LOCALE } from '@i18n/guestLocale';
import { addressOf } from '@/sheet/cellKey';
import { createCellEditor, type CellEditor, type EditorMode } from '@/sheet/cellEditor';
import type { EditRefusal, OpenSheet } from '@/sheet/openSheet';
import {
  clampPosition,
  contains,
  createSelection,
  type CellPosition,
  type SheetSelection,
} from '@/sheet/selection';

export interface Grid {
  sheet: OpenSheet;
  selection: SheetSelection;
  editor: CellEditor;
  canEdit: () => boolean;
  focusActive: () => void;
  shownRowCount: () => number;
  setShownRowCount: (count: number) => void;
  localContentAt: (row: number, column: number) => string;
  startEditing: (mode: EditorMode, draft?: string) => void;
  startEditingInBar: () => void;
  save: () => FormulaProblem | null;
  cancel: () => void;
  moveTo: (position: CellPosition, extend?: boolean) => void;
  moveBy: (rows: number, columns: number, extend?: boolean) => void;
  clearSelected: () => void;
  lastFilledCell: () => CellPosition;
}

export function localeOf(language: string): Locale {
  const parsed = localeSchema.safeParse(language);
  return parsed.success ? parsed.data : DEFAULT_LOCALE;
}

function problemOf(content: string): FormulaProblem | null {
  if (!content.startsWith('=')) return null;
  const parsed = parseFormula(content);
  return parsed.ok ? null : parsed.problem;
}

function filledKeys(sheet: OpenSheet): Set<string> {
  const keys = new Set<string>();
  for (const key of sheet.contentKeys()) {
    const { row, column } = addressOf(key);
    if (sheet.getCell(row, column) !== '') keys.add(key);
  }
  return keys;
}

export function useGrid(
  sheet: OpenSheet,
  editable: boolean,
  onRefused: (refusal: EditRefusal) => void,
): Grid {
  const { i18n } = useTranslation();
  const latest = useRef({ onRefused, editable, language: i18n.language });
  useLayoutEffect(() => {
    latest.current = { onRefused, editable, language: i18n.language };
  });
  const canEdit = () => latest.current.editable;
  const refuse = (refusal: EditRefusal) => latest.current.onRefused(refusal);
  const currentLocale = () => localeOf(latest.current.language);

  const [grid] = useState((): Grid => {
    const selection = createSelection();
    const editor = createCellEditor();
    let rowCount = 1;

    const localContentAt = (row: number, column: number) =>
      toLocalContent(sheet.getCell(row, column), currentLocale());

    function startEditing(mode: EditorMode, draft?: string) {
      if (!canEdit()) return;
      const { row, column } = selection.active();
      const content = localContentAt(row, column);
      selection.reveal({ row, column });
      editor.open({
        row,
        column,
        draft: draft ?? content,
        openedDraft: content,
        openedAt: sheet.versionSeenAt(row, column),
        mode,
        place: 'cell',
      });
    }

    function save(): FormulaProblem | null {
      const open = editor.current();
      if (!open) return null;
      if (open.draft === open.openedDraft) {
        editor.close();
        return null;
      }
      const typed = toCanonicalContent(open.draft, currentLocale());
      const problem = problemOf(typed);
      if (problem) {
        editor.update({ problem });
        return problem;
      }
      sheet.edit(open.row, open.column, typed, open.openedAt);
      editor.close();
      return null;
    }

    function moveTo(position: CellPosition, extend = false) {
      selection.setWantsFocus(true);
      selection.select(clampPosition(position, rowCount), extend);
    }

    return {
      sheet,
      selection,
      editor,
      canEdit,
      focusActive() {
        const { row, column } = selection.active();
        selection.setWantsFocus(true);
        document
          .querySelector<HTMLElement>(`td[data-cell="${row}:${column}"]`)
          ?.focus({ preventScroll: true });
      },
      shownRowCount: () => rowCount,
      setShownRowCount(count) {
        rowCount = count;
      },
      localContentAt,
      startEditing,
      startEditingInBar() {
        if (!canEdit()) return;
        if (!editor.current()) startEditing('changing');
        editor.update({ place: 'bar' });
      },
      save,
      cancel: () => editor.close(),
      moveTo,
      moveBy(rows, columns, extend = false) {
        const from = extend ? selection.corner() : selection.active();
        moveTo({ row: from.row + rows, column: from.column + columns }, extend);
      },
      clearSelected() {
        if (!canEdit()) return;
        const range = selection.range();
        const cells = [...filledKeys(sheet)]
          .map(addressOf)
          .filter(({ row, column }) => contains(range, row, column))
          .map(({ row, column }) => ({ row, column, content: '' }));
        const refusal = sheet.editCells(cells);
        if (refusal) refuse(refusal);
      },
      lastFilledCell() {
        let last = { row: 0, column: 0 };
        for (const key of filledKeys(sheet)) {
          const { row, column } = addressOf(key);
          last = { row: Math.max(last.row, row), column: Math.max(last.column, column) };
        }
        return last;
      },
    };
  });

  return grid;
}
