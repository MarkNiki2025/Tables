import { CONTENT_MAX_LENGTH } from '@gridly/shared/document';
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import type { Grid } from '@features/sheet/hooks/useGrid';
import type { ColoredReference } from '@/sheet/grid/draftReferences';
import { REFERENCE_TEXTS } from './referenceColor';

interface FormulaInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> {
  grid: Grid;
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

export function FormulaInput({
  grid,
  value,
  colored = true,
  wrapperClassName = 'size-full',
  className,
  onAttach,
  onBeforeDraft,
  ...inputProps
}: FormulaInputProps) {
  const { editor } = grid;
  const picked = useSyncExternalStore(editor.subscribe, () => editor.current()?.picked ?? null);
  const references = useSyncExternalStore(editor.subscribe, grid.draftReferences);
  const shown = colored ? references : [];
  const isColored = shown.length > 0;
  const field = useRef<HTMLInputElement | null>(null);
  const layer = useRef<HTMLDivElement>(null);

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
      field.current.setSelectionRange(picked.end, picked.end);
    }
  }, [picked]);
  useLayoutEffect(followScroll);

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
    </div>
  );
}
