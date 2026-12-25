import { localeSchema, type Locale } from '@gridly/shared/contracts';
import { CONTENT_MAX_LENGTH } from '@gridly/shared/document';
import {
  parseFormula,
  toCanonicalContent,
  toLocalContent,
  type FormulaProblem,
} from '@gridly/shared/formula';
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_LOCALE } from '@i18n/guestLocale';
import { cellAddress } from '@/sheet/address';
import { displayCell } from '@/sheet/displayValue';
import type { OpenSheet } from '@/sheet/openSheet';
import { RemoteCursors } from './RemoteCursors';

function revealCell(cell: HTMLTableCellElement) {
  const viewport = cell.closest<HTMLElement>('[data-grid-viewport]');
  const row = cell.parentElement;
  const rowHeader = row?.firstElementChild;
  if (!viewport || !row || !(rowHeader instanceof HTMLElement)) return;

  const current = viewport.scrollLeft;
  const viewportLeft = viewport.getBoundingClientRect().left;
  const frozenWidth = rowHeader.offsetWidth;
  const startOf = (element: Element) =>
    element.getBoundingClientRect().left - viewportLeft + current - frozenWidth;
  const left = startOf(cell);
  const right = left + frozenWidth + cell.offsetWidth - viewport.clientWidth;

  const needed = Math.max(right, current);
  const columnStarts = [...row.children]
    .filter((sibling) => sibling !== rowHeader)
    .map(startOf)
    .filter((start) => start >= needed - 1);
  const target = current > left ? left : Math.min(left, ...columnStarts);
  if (Math.abs(target - current) >= 1) viewport.scrollLeft = target;
}

function localeOf(language: string): Locale {
  const parsed = localeSchema.safeParse(language);
  return parsed.success ? parsed.data : DEFAULT_LOCALE;
}

function problemOf(content: string): FormulaProblem | null {
  if (!content.startsWith('=')) return null;
  const parsed = parseFormula(content);
  return parsed.ok ? null : parsed.problem;
}

interface SheetCellProps {
  sheet: OpenSheet;
  row: number;
  column: number;
  editable: boolean;
}

export function SheetCell({ sheet, row, column, editable }: SheetCellProps) {
  const { t, i18n } = useTranslation();
  const locale = localeOf(i18n.language);
  const content = useSyncExternalStore(sheet.subscribe, () => sheet.getCell(row, column));
  const value = useSyncExternalStore(sheet.subscribe, () => sheet.getValue(row, column));
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState<FormulaProblem | null>(null);
  const editing = useRef(false);
  const returnFocus = useRef(false);
  const openedAt = useRef(0);
  const openedDraft = useRef('');
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const address = cellAddress(row, column);
  const label = t('editor.cell', { address });
  const shown = displayCell(content, value, locale);
  const problemId = `formula-problem-${address}`;

  const isEditing = draft !== null;

  useEffect(() => {
    if (isEditing) {
      input.current?.focus({ preventScroll: true });
      return;
    }
    if (!returnFocus.current) return;
    returnFocus.current = false;
    button.current?.focus({ preventScroll: true });
  }, [isEditing]);

  function startEditing() {
    editing.current = true;
    openedAt.current = sheet.versionSeenAt(row, column);
    openedDraft.current = toLocalContent(content, locale);
    setProblem(null);
    setDraft(openedDraft.current);
  }

  function closeEditor() {
    editing.current = false;
    setProblem(null);
    setDraft(null);
  }

  function saveDraft(): FormulaProblem | null {
    if (!editing.current || draft === null) return null;
    if (draft === openedDraft.current) {
      closeEditor();
      return null;
    }
    const typed = toCanonicalContent(draft, locale);
    const found = problemOf(typed);
    if (found) {
      setProblem(found);
      return found;
    }
    sheet.edit(row, column, typed, openedAt.current);
    closeEditor();
    return null;
  }

  function pointAt(found: FormulaProblem) {
    const field = input.current;
    if (!field) return;
    const position = found.code === 'FORMULA_SYNTAX' ? found.position : field.value.length;
    field.setSelectionRange(position, position);
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      returnFocus.current = true;
      closeEditor();
      return;
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const found = saveDraft();
    if (found) pointAt(found);
    else returnFocus.current = true;
  }

  const cellClasses =
    'relative h-9 min-w-28 scroll-mt-9 max-w-60 border-r border-b border-line p-0';
  const cursors = <RemoteCursors presence={sheet.presence} row={row} column={column} />;

  if (!editable) {
    return (
      <td className={cellClasses}>
        <span className="block truncate px-2">{shown}</span>
        {cursors}
      </td>
    );
  }

  return (
    <td
      className={cellClasses}
      onFocus={(event) => {
        const cell = event.currentTarget;
        sheet.select({ row, column });
        requestAnimationFrame(() => revealCell(cell));
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Element) || !next.closest('[data-grid-viewport]')) sheet.select(null);
      }}
    >
      {draft === null ? (
        <button
          ref={button}
          type="button"
          aria-label={shown === '' ? label : `${label}: ${shown}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={startEditing}
          className="block size-full truncate px-2 text-start hover:bg-highlight"
        >
          {shown}
        </button>
      ) : (
        <div className="relative size-full">
          <input
            aria-label={label}
            aria-invalid={problem !== null}
            aria-describedby={problem ? problemId : undefined}
            value={draft}
            maxLength={CONTENT_MAX_LENGTH}
            ref={input}
            onChange={(event) => {
              setProblem(null);
              setDraft(event.target.value);
            }}
            onKeyDown={handleKey}
            onBlur={saveDraft}
            className="size-full bg-surface px-2 outline-2 -outline-offset-2 outline-selection aria-invalid:outline-error"
          />
          {problem && (
            <p
              id={problemId}
              role="alert"
              className="absolute top-full left-0 z-20 w-60 rounded-b border border-error bg-surface px-2 py-1 text-sm text-error shadow"
            >
              {t(`errors.${problem.code}`)}
            </p>
          )}
        </div>
      )}
      {cursors}
    </td>
  );
}
