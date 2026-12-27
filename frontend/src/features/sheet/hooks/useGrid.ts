import type { CellFormat, FormattedCell, StructureChange } from '@gridly/shared/contracts';
import { CONTENT_MAX_LENGTH, positionAfter } from '@gridly/shared/document';
import {
  followStructureChange,
  parseFormula,
  readFormulaDraft,
  toCanonicalContent,
  toLocalContent,
  type FormulaProblem,
} from '@gridly/shared/formula';
import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addressOf, cellAddress } from '@entities/sheet/cell/address';
import { parseTsv, toTsv } from '@features/sheet/grid/clipboard';
import { displayCell } from '@entities/sheet/cell/displayValue';
import { localeOf } from '@i18n/index';
import { fillCells } from '@features/sheet/grid/fillCells';
import {
  colorReferences,
  referenceText,
  replaceSpan,
  type ColoredReference,
} from '@features/sheet/grid/draftReferences';
import { formattedRange, movedFormats, repeatedFormats } from '@features/sheet/grid/formatCells';
import {
  copiedRange,
  movedCells,
  pastedCells,
  readBlock,
  type FilledCell,
  type PasteRefusal,
  type Pasted,
} from '@features/sheet/grid/pasteCells';
import {
  createCellEditor,
  type CellEditor,
  type EditorMode,
} from '@features/sheet/grid/cellEditor';
import type { EditRefusal, FormatEdit, OpenSheet } from '@entities/sheet/store/openSheet';
import {
  clampPosition,
  contains,
  createSelection,
  rangeOf,
  type CellPosition,
  type CellRange,
  type SheetSelection,
} from '@features/sheet/grid/selection';
import { rangeAfter } from '@features/sheet/grid/selection';

export interface GridRefusal {
  code:
    | EditRefusal
    | PasteRefusal
    | 'BROKEN_FORMULA'
    | 'CONTENT_TOO_LONG'
    | 'MOVE_SOURCE_CHANGED'
    | 'EDITED_CELL_DELETED'
    | 'EDITED_CELL_RESTORED'
    | 'EDITED_CELL_FORBIDDEN';
  address?: string;
  text?: string;
}

interface RememberedCopy {
  text: string;
  block: string[][];
  formats: (CellFormat | null)[][];
  origin: CellPosition;
  cut: CellRange | null;
}

const LINE_BREAK = /\r\n|\r|\n/g;
const NO_REFERENCES: ColoredReference[] = [];

function sameText(copied: string, pasted: string): boolean {
  const normalized = pasted.replace(LINE_BREAK, '\n');
  return normalized === copied || normalized === `${copied}\n`;
}

interface RefusableMove {
  source: CellRange | null;
  to: CellPosition;
  contents: string[][];
}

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
  typeDraft: (draft: string, caret: number) => void;
  moveCaret: (start: number, end: number) => void;
  pickReference: (anchor: CellPosition, corner: CellPosition) => boolean;
  draftReferences: () => ColoredReference[];
  save: () => FormulaProblem | null;
  cancel: () => void;
  moveTo: (position: CellPosition, extend?: boolean) => void;
  moveBy: (rows: number, columns: number, extend?: boolean) => void;
  clearSelected: () => void;
  formatSelection: <Key extends keyof CellFormat>(key: Key, value: CellFormat[Key]) => void;
  toggleFormat: <Key extends keyof CellFormat>(key: Key, value: CellFormat[Key]) => void;
  fill: (source: CellRange, area: CellRange) => void;
  fillSelection: (direction: 'down' | 'right') => void;
  lastFilledCell: () => CellPosition;
  copy: () => string;
  cut: () => string;
  paste: (text: string) => void;
  cancelCut: () => boolean;
  moveAgain: (operationId: string) => void;
  keepRefusedMove: (operationId: string) => void;
  shareSelection: (shared: boolean) => void;
  changeStructure: (change: StructureChange) => void;
}

function problemOf(content: string): FormulaProblem | null {
  if (!content.startsWith('=')) return null;
  const parsed = parseFormula(content);
  return parsed.ok ? null : parsed.problem;
}

function filledCells(sheet: OpenSheet): FilledCell[] {
  const cells = new Map<string, FilledCell>();
  for (const key of sheet.contentKeys()) {
    const { row, column } = addressOf(key);
    const content = sheet.getCell(row, column);
    if (content !== '') cells.set(key, { row, column, content });
  }
  return [...cells.values()];
}

function formattedCells(sheet: OpenSheet): FormattedCell[] {
  const cells = new Map<string, FormattedCell>();
  for (const key of sheet.formatKeys()) {
    const { row, column } = addressOf(key);
    const format = sheet.getFormat(row, column);
    if (format) cells.set(key, { row, column, format });
  }
  return [...cells.values()];
}

function followBlock(block: string[][], change: StructureChange): string[][] {
  return block.map((row) => row.map((content) => followStructureChange(content, change)));
}

function followMove(move: RefusableMove, change: StructureChange): RefusableMove {
  return {
    source: move.source && rangeAfter(change, move.source),
    to: positionAfter(change, move.to) ?? move.to,
    contents: followBlock(move.contents, change),
  };
}

function followCopy(copy: RememberedCopy, change: StructureChange): RememberedCopy | null {
  const cut = copy.cut && rangeAfter(change, copy.cut);
  if (copy.cut && !cut) return null;
  return {
    ...copy,
    block: followBlock(copy.block, change),
    origin: positionAfter(change, copy.origin) ?? copy.origin,
    cut,
  };
}

function brokenFormulaIn(cells: Pasted['cells']): string | null {
  const broken = cells.find(({ content }) => problemOf(content) !== null);
  return broken ? cellAddress(broken.row, broken.column) : null;
}

export function useGrid(
  sheet: OpenSheet,
  allowsEditing: boolean,
  onRefused: (refusal: GridRefusal) => void,
): Grid {
  const { i18n } = useTranslation();
  const latest = useRef({ onRefused, allowsEditing, language: i18n.language });
  useLayoutEffect(() => {
    latest.current = { onRefused, allowsEditing, language: i18n.language };
  });
  const canEdit = () => {
    const role = sheet.getView().header?.role;
    return latest.current.allowsEditing && role !== undefined && role !== 'VIEWER';
  };
  const refuse = (refusal: GridRefusal) => latest.current.onRefused(refusal);
  const currentLocale = () => localeOf(latest.current.language);

  const [grid] = useState((): Grid => {
    const selection = createSelection();
    const editor = createCellEditor();
    let rowCount = 1;
    let remembered: RememberedCopy | null = null;
    const waitingMoves = new Map<string, RefusableMove>();
    const refusedMoves = new Map<string, RefusableMove>();

    function forgetAnsweredMoves() {
      for (const operationId of waitingMoves.keys()) {
        if (!sheet.isWaiting(operationId)) waitingMoves.delete(operationId);
      }
    }
    let sharing = false;

    function sendSelection() {
      if (!sharing) return;
      const { top, left, bottom, right } = selection.range();
      sheet.select({ from: { row: top, column: left }, to: { row: bottom, column: right } });
    }
    selection.subscribe(sendSelection);

    function followDraft(draft: string, change: StructureChange): string {
      const typed = toCanonicalContent(draft, currentLocale());
      if (problemOf(typed)) return draft;
      return toLocalContent(followStructureChange(typed, change), currentLocale());
    }

    function followEditor(change: StructureChange) {
      const open = editor.current();
      if (!open) return;
      const moved = positionAfter(change, open);
      if (!moved) {
        editor.close();
        refuse({
          code: 'EDITED_CELL_DELETED',
          address: cellAddress(open.row, open.column),
          text: open.draft,
        });
        return;
      }
      const draft = followDraft(open.draft, change);
      editor.update({
        row: moved.row,
        column: moved.column,
        draft,
        ...(draft === open.draft ? {} : { caret: draft.length, picked: null }),
        openedDraft: followDraft(open.openedDraft, change),
      });
    }

    function followMoves(moves: Map<string, RefusableMove>, change: StructureChange) {
      for (const [operationId, refusable] of moves) {
        moves.set(operationId, followMove(refusable, change));
      }
    }

    function forgetRestoredContent() {
      const open = editor.current();
      if (open) {
        editor.close();
        refuse({
          code: 'EDITED_CELL_RESTORED',
          address: cellAddress(open.row, open.column),
          text: open.draft,
        });
      }
      remembered = null;
      selection.setCut(null);
      for (const moves of [waitingMoves, refusedMoves]) {
        for (const [operationId, refusable] of moves) {
          moves.set(operationId, { ...refusable, source: null });
        }
      }
    }

    sheet.subscribe(() => {
      const open = editor.current();
      if (!open || sheet.getView().header?.role !== 'VIEWER') return;
      editor.close();
      if (open.draft === open.openedDraft) return;
      refuse({
        code: 'EDITED_CELL_FORBIDDEN',
        address: cellAddress(open.row, open.column),
        text: open.draft,
      });
    });

    sheet.onStructureChange(({ change }) => {
      if (change.type === 'RESTORE') {
        forgetRestoredContent();
        return;
      }
      followEditor(change);
      remembered = remembered && followCopy(remembered, change);
      followMoves(waitingMoves, change);
      followMoves(refusedMoves, change);
      selection.follow(change, rowCount);
    });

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

    let read: { draft: string; language: string; references: ColoredReference[] } | null = null;

    function draftReferences(): ColoredReference[] {
      const open = editor.current();
      if (!open?.draft.startsWith('=')) return NO_REFERENCES;
      const { draft } = open;
      const { language } = latest.current;
      if (read?.draft !== draft || read.language !== language) {
        const { references } = readFormulaDraft(draft, draft.length, currentLocale());
        read = { draft, language, references: colorReferences(references) };
      }
      return read.references;
    }

    function pickReference(anchor: CellPosition, corner: CellPosition): boolean {
      const open = editor.current();
      if (!open) return false;
      const { draft, caret, picked } = open;
      if (!picked && !readFormulaDraft(draft, caret, currentLocale()).canInsertReference) {
        return false;
      }
      const at = picked ?? { start: caret, end: caret };
      const text = referenceText(rangeOf(anchor, corner));
      const next = replaceSpan(draft, at, text);
      const end = at.start + text.length;
      if (next.length <= CONTENT_MAX_LENGTH) {
        editor.update({ draft: next, caret: end, picked: { start: at.start, end }, problem: null });
      }
      return true;
    }

    function formatSelection<Key extends keyof CellFormat>(key: Key, value: CellFormat[Key]) {
      if (!canEdit()) return;
      const edits = formattedRange(selection.range(), sheet.getFormat, key, value);
      const refusal = typeof edits === 'string' ? edits : sheet.formatCells(edits);
      if (refusal) refuse({ code: refusal });
    }

    function toggleFormat<Key extends keyof CellFormat>(key: Key, value: CellFormat[Key]) {
      const { row, column } = selection.active();
      const isActive = sheet.getFormat(row, column)?.[key] === value;
      formatSelection(key, isActive ? undefined : value);
    }

    function moveTo(position: CellPosition, extend = false) {
      selection.setWantsFocus(true);
      selection.select(clampPosition(position, rowCount), extend);
    }

    function copy(): string {
      const range = selection.range();
      const copied = copiedRange(range, [...filledCells(sheet), ...formattedCells(sheet)]);
      const locale = currentLocale();
      const shown = readBlock(copied, (row, column) =>
        displayCell(sheet.getCell(row, column), sheet.getValue(row, column), locale),
      );
      const text = toTsv(shown);
      remembered = {
        text,
        block: readBlock(copied, sheet.getCell),
        formats: readBlock(copied, sheet.getFormat),
        origin: { row: copied.top, column: copied.left },
        cut: null,
      };
      selection.setCut(null);
      return text;
    }

    function write(
      result: Pasted | PasteRefusal,
      allOrNothing: boolean,
      formats: FormatEdit[],
      operationId?: string,
    ): boolean {
      if (typeof result === 'string') {
        refuse({ code: result });
        return false;
      }
      const address = brokenFormulaIn(result.cells);
      if (address) {
        refuse({ code: 'BROKEN_FORMULA', address });
        return false;
      }
      const tooLong = result.cells.find(({ content }) => content.length > CONTENT_MAX_LENGTH);
      if (tooLong) {
        refuse({ code: 'CONTENT_TOO_LONG', address: cellAddress(tooLong.row, tooLong.column) });
        return false;
      }
      const refusal = sheet.editCells(result.cells, allOrNothing, operationId, formats);
      if (refusal) {
        refuse({ code: refusal });
        return false;
      }
      selection.setWantsFocus(true);
      selection.selectRange(
        { row: result.area.top, column: result.area.left },
        { row: result.area.bottom, column: result.area.right },
      );
      return true;
    }

    function fill(source: CellRange, area: CellRange) {
      if (!canEdit()) return;
      const filled = {
        top: Math.min(source.top, area.top),
        left: Math.min(source.left, area.left),
        bottom: Math.max(source.bottom, area.bottom),
        right: Math.max(source.right, area.right),
      };
      const size = {
        height: source.bottom - source.top + 1,
        width: source.right - source.left + 1,
      };
      const formats = repeatedFormats(
        area,
        { row: source.top, column: source.left },
        size,
        (row, column) => sheet.getFormat(source.top + row, source.left + column),
        sheet.getFormat,
      );
      write({ cells: fillCells(source, area, sheet.getCell), area: filled }, false, formats);
    }

    function move(source: CellRange, to: CellPosition) {
      const operationId = crypto.randomUUID();
      const contents = readBlock(source, sheet.getCell);
      const result = movedCells(source, to, filledCells(sheet));
      const formats = movedFormats(source, to, formattedCells(sheet), sheet.getFormat);
      const moved = write(result, true, formats, operationId);
      forgetAnsweredMoves();
      if (moved) waitingMoves.set(operationId, { source, to, contents });
      return moved;
    }

    function textToBlock(text: string): string[][] {
      const locale = currentLocale();
      return parseTsv(text).map((row) =>
        row.map((cell) => toCanonicalContent(cell.replace(LINE_BREAK, ' '), locale)),
      );
    }

    function copiedFormats(
      { formats }: RememberedCopy,
      result: Pasted | PasteRefusal,
    ): FormatEdit[] {
      if (typeof result === 'string') return [];
      const { area } = result;
      return repeatedFormats(
        area,
        { row: area.top, column: area.left },
        { height: formats.length, width: formats[0]?.length ?? 1 },
        (row, column) => formats[row]?.[column] ?? null,
        sheet.getFormat,
      );
    }

    function paste(text: string) {
      if (!canEdit()) return;
      const target = selection.range();
      const own = remembered && sameText(remembered.text, text) ? remembered : null;
      if (own?.cut) {
        if (move(own.cut, { row: target.top, column: target.left })) {
          remembered = null;
          selection.setCut(null);
        }
        return;
      }
      const block = own ? own.block : textToBlock(text);
      if (block.length === 0) return;
      const result = pastedCells(block, own ? own.origin : null, target, sheet.getCell);
      write(result, false, own ? copiedFormats(own, result) : []);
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
      typeDraft(draft, caret) {
        editor.update({ draft, caret, picked: null, problem: null });
      },
      moveCaret(start, end) {
        const open = editor.current();
        if (!open) return;
        const picked = start === end && open.picked?.end === end ? open.picked : null;
        if (open.caret !== end || open.picked !== picked) editor.update({ caret: end, picked });
      },
      pickReference,
      draftReferences,
      save,
      cancel: () => editor.close(),
      moveTo,
      formatSelection,
      toggleFormat,
      moveBy(rows, columns, extend = false) {
        const from = extend ? selection.corner() : selection.active();
        moveTo({ row: from.row + rows, column: from.column + columns }, extend);
      },
      fill,
      fillSelection(direction) {
        const range = selection.range();
        const isDown = direction === 'down';
        if (isDown ? range.top === range.bottom : range.left === range.right) return;
        const source = isDown ? { ...range, bottom: range.top } : { ...range, right: range.left };
        fill(
          source,
          isDown ? { ...range, top: range.top + 1 } : { ...range, left: range.left + 1 },
        );
      },
      clearSelected() {
        if (!canEdit()) return;
        const range = selection.range();
        const cells = filledCells(sheet)
          .filter(({ row, column }) => contains(range, row, column))
          .map(({ row, column }) => ({ row, column, content: '' }));
        const refusal = sheet.editCells(cells);
        if (refusal) refuse({ code: refusal });
      },
      lastFilledCell() {
        let last = { row: 0, column: 0 };
        for (const { row, column } of filledCells(sheet)) {
          last = { row: Math.max(last.row, row), column: Math.max(last.column, column) };
        }
        return last;
      },
      copy,
      cut() {
        const text = copy();
        if (canEdit() && remembered) {
          remembered.cut = selection.range();
          selection.setCut(remembered.cut);
        }
        return text;
      },
      paste,
      cancelCut() {
        if (!selection.cutRange()) return false;
        remembered = null;
        selection.setCut(null);
        return true;
      },
      changeStructure(change) {
        if (canEdit()) sheet.changeStructure(change);
      },
      shareSelection(shared) {
        sharing = shared;
        if (shared) sendSelection();
        else sheet.select(null);
      },
      keepRefusedMove(operationId) {
        const refused = waitingMoves.get(operationId);
        if (refused) refusedMoves.set(operationId, refused);
        forgetAnsweredMoves();
      },
      moveAgain(operationId) {
        const refused = refusedMoves.get(operationId);
        refusedMoves.delete(operationId);
        if (!refused || !canEdit()) return;
        const { source } = refused;
        const now = source && readBlock(source, sheet.getCell);
        if (!source || JSON.stringify(now) !== JSON.stringify(refused.contents)) {
          refuse({ code: 'MOVE_SOURCE_CHANGED' });
          return;
        }
        move(source, refused.to);
      },
    };
  });

  return grid;
}
