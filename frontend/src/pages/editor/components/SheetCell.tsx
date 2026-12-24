import { CONTENT_MAX_LENGTH } from '@gridly/shared/document';
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { cellAddress } from '@/sheet/address';
import type { OpenSheet } from '@/sheet/openSheet';

function revealCell(cell: HTMLTableCellElement) {
  const viewport = cell.closest<HTMLElement>('[data-grid-viewport]');
  const row = cell.parentElement;
  const rowHeader = row?.firstElementChild;
  if (!viewport || !row || !(rowHeader instanceof HTMLElement)) return;

  const frozenWidth = rowHeader.offsetWidth;
  const left = cell.offsetLeft - frozenWidth;
  const right = cell.offsetLeft + cell.offsetWidth - viewport.clientWidth;

  const current = viewport.scrollLeft;
  const needed = Math.max(right, current);
  const columnStarts = [...row.children]
    .filter(
      (sibling): sibling is HTMLElement => sibling !== rowHeader && sibling instanceof HTMLElement,
    )
    .map((sibling) => sibling.offsetLeft - frozenWidth)
    .filter((start) => start >= needed - 1);
  const target = current > left ? left : Math.min(left, ...columnStarts);
  if (Math.abs(target - current) >= 1) viewport.scrollLeft = target;
}

interface SheetCellProps {
  sheet: OpenSheet;
  row: number;
  column: number;
  editable: boolean;
}

export function SheetCell({ sheet, row, column, editable }: SheetCellProps) {
  const { t } = useTranslation();
  const content = useSyncExternalStore(sheet.subscribe, () => sheet.getCell(row, column));
  const [draft, setDraft] = useState<string | null>(null);
  const editing = useRef(false);
  const returnFocus = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const label = t('editor.cell', { address: cellAddress(row, column) });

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
    setDraft(content);
  }

  function finishEditing(save: boolean) {
    if (!editing.current || draft === null) return;
    editing.current = false;
    if (save && draft !== content) sheet.edit(row, column, draft);
    setDraft(null);
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    returnFocus.current = true;
    finishEditing(event.key === 'Enter');
  }

  const cellClasses = 'h-9 min-w-28 max-w-60 border-r border-b border-line p-0';

  if (!editable) {
    return (
      <td className={cellClasses}>
        <span className="block truncate px-2">{content}</span>
      </td>
    );
  }

  return (
    <td
      className={cellClasses}
      onFocus={(event) => {
        const cell = event.currentTarget;
        requestAnimationFrame(() => revealCell(cell));
      }}
    >
      {draft === null ? (
        <button
          ref={button}
          type="button"
          aria-label={content === '' ? label : `${label}: ${content}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={startEditing}
          className="block size-full truncate px-2 text-start hover:bg-highlight"
        >
          {content}
        </button>
      ) : (
        <input
          aria-label={label}
          value={draft}
          maxLength={CONTENT_MAX_LENGTH}
          ref={input}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKey}
          onBlur={() => finishEditing(true)}
          className="size-full bg-surface px-2 outline-2 -outline-offset-2 outline-selection"
        />
      )}
    </td>
  );
}
