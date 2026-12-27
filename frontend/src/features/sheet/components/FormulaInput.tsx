import { CONTENT_MAX_LENGTH } from '@gridly/shared/document';
import type { FunctionName } from '@gridly/shared/formula';
import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { Grid } from '@features/sheet/hooks/useGrid';
import { localeOf } from '@i18n/index';
import { replaceSpan, type ColoredReference } from '@features/sheet/grid/draftReferences';
import type { EditorPlace } from '@features/sheet/grid/cellEditor';
import { formulaHint } from '@features/sheet/grid/formulaHint';
import { FormulaHint, optionId } from './FormulaHint';
import { REFERENCE_TEXTS } from '@features/sheet/utils/referenceColor';

interface FormulaInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> {
  grid: Grid;
  place: EditorPlace;
  value: string;
  colored?: boolean;
  wrapperClassName?: string;
  onAttach?: (field: HTMLInputElement) => void;
  onBeforeDraft?: () => void;
}

function coloredText(text: string, references: ColoredReference[]): ReactNode[] {
  const parts: ReactNode[] = [];
  let shown = 0;
  for (const { start, end, color } of references) {
    parts.push(
      text.slice(shown, start),
      <span key={start} data-reference={color} className={REFERENCE_TEXTS[color]}>
        {text.slice(start, end)}
      </span>,
    );
    shown = end;
  }
  parts.push(text.slice(shown));
  return parts;
}

function placeCaret(field: HTMLInputElement, position: number) {
  field.setSelectionRange(position, position);
  if (position === field.value.length) field.scrollLeft = field.scrollWidth;
}

export function FormulaInput({
  grid,
  place,
  value,
  colored = true,
  wrapperClassName = 'size-full',
  className,
  onAttach,
  onBeforeDraft,
  onKeyDown,
  ...inputProps
}: FormulaInputProps) {
  const { editor } = grid;
  const picked = useSyncExternalStore(editor.subscribe, () => editor.current()?.picked ?? null);
  const references = useSyncExternalStore(editor.subscribe, grid.draftReferences);
  const shown = colored ? references : [];
  const isColored = shown.length > 0;
  const field = useRef<HTMLInputElement | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const open = useSyncExternalStore(editor.subscribe, editor.current);
  const { i18n } = useTranslation();
  const hintId = useId();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [chosen, setChosen] = useState({ typed: '', index: 0 });
  const caretToSet = useRef<number | null>(null);
  const hint =
    open && open.place === place && !open.problem
      ? formulaHint(open.draft, open.caret, localeOf(i18n.language))
      : null;
  const list = hint?.kind === 'names' && dismissed !== open?.draft ? hint : null;
  const choice = list && chosen.typed === list.typed ? chosen.index : 0;
  const shownHint = hint?.kind === 'parameters' ? hint : list;

  const attach = useCallback(
    (element: HTMLInputElement | null) => {
      field.current = element;
      if (element) onAttach?.(element);
    },
    [onAttach],
  );

  const followScroll = () => {
    if (layer.current && field.current) layer.current.scrollLeft = field.current.scrollLeft;
  };

  useLayoutEffect(() => {
    if (picked && field.current && document.activeElement === field.current) {
      placeCaret(field.current, picked.end);
    }
  }, [picked]);
  useLayoutEffect(followScroll);
  useLayoutEffect(() => {
    if (caretToSet.current === null || !field.current) return;
    placeCaret(field.current, caretToSet.current);
    caretToSet.current = null;
  });

  function insertFunction(name: FunctionName) {
    const current = editor.current();
    if (!current || !list) return;
    const draft = replaceSpan(current.draft, list, `${name}(`);
    if (draft.length > CONTENT_MAX_LENGTH) return;
    const caret = list.start + name.length + 1;
    caretToSet.current = caret;
    grid.typeDraft(draft, caret);
  }

  function handleListKey(event: KeyboardEvent<HTMLInputElement>): boolean {
    if (!list) return false;
    const { names, typed } = list;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const name = names[choice];
    if (step) setChosen({ typed, index: (choice + step + names.length) % names.length });
    else if (event.key === 'Escape') setDismissed(open?.draft ?? null);
    else if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && name) {
      insertFunction(name);
    } else return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  return (
    <div className={`relative bg-surface ${wrapperClassName}`}>
      {isColored && (
        <div
          ref={layer}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center overflow-hidden px-2 whitespace-pre"
        >
          <span className="pr-2">{coloredText(value, shown)}</span>
        </div>
      )}
      <input
        {...inputProps}
        ref={attach}
        value={value}
        aria-autocomplete="list"
        aria-controls={list ? hintId : undefined}
        aria-activedescendant={list?.names[choice] && optionId(hintId, list.names[choice])}
        onKeyDown={(event) => {
          if (!handleListKey(event)) onKeyDown?.(event);
        }}
        maxLength={CONTENT_MAX_LENGTH}
        onChange={(event) => {
          onBeforeDraft?.();
          const { value: draft, selectionStart } = event.target;
          grid.typeDraft(draft, selectionStart ?? draft.length);
        }}
        onSelect={(event) => {
          const { selectionStart, selectionEnd } = event.currentTarget;
          if (colored) grid.moveCaret(selectionStart ?? 0, selectionEnd ?? 0);
          followScroll();
        }}
        onScroll={followScroll}
        className={`relative bg-transparent ${className ?? ''} ${
          isColored ? 'text-transparent caret-ink selection:bg-selection/30' : ''
        }`}
      />
      {shownHint && (
        <FormulaHint id={hintId} hint={shownHint} choice={choice} onChoose={insertFunction} />
      )}
    </div>
  );
}
