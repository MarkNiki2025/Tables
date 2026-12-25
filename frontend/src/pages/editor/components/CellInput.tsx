import { CONTENT_MAX_LENGTH } from '@gridly/shared/document';
import type { FormulaProblem } from '@gridly/shared/formula';
import { useCallback, useSyncExternalStore, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Grid } from '@pages/editor/hooks/useGrid';

interface CellInputProps {
  grid: Grid;
  label: string;
  problemId: string;
}

const TYPING_MOVES: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

export function isFormulaBar(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-formula-bar]') !== null;
}

export function pointAt(field: HTMLInputElement | null, problem: FormulaProblem) {
  if (!field) return;
  const position = problem.code === 'FORMULA_SYNTAX' ? problem.position : field.value.length;
  field.setSelectionRange(position, position);
}

export function CellInput({ grid, label, problemId }: CellInputProps) {
  const { t } = useTranslation();
  const { editor } = grid;
  const open = useSyncExternalStore(editor.subscribe, editor.current);
  const focusWhenOpenedHere = useCallback(
    (field: HTMLInputElement | null) => {
      if (field && editor.current()?.place === 'cell') field.focus({ preventScroll: true });
    },
    [editor],
  );

  if (!open) return null;

  function finish(field: HTMLInputElement, rows: number, columns: number) {
    const problem = grid.save();
    if (problem) pointAt(field, problem);
    else grid.moveBy(rows, columns);
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    event.stopPropagation();
    const field = event.currentTarget;
    const typingMove = open?.mode === 'typing' ? TYPING_MOVES[event.key] : undefined;
    if (event.key === 'Escape') {
      event.preventDefault();
      grid.cancel();
      grid.focusActive();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      finish(field, event.shiftKey ? -1 : 1, 0);
    } else if (event.key === 'Tab') {
      event.preventDefault();
      finish(field, 0, event.shiftKey ? -1 : 1);
    } else if (typingMove) {
      event.preventDefault();
      finish(field, ...typingMove);
    }
  }

  return (
    <div className="relative size-full">
      <input
        ref={focusWhenOpenedHere}
        aria-label={label}
        aria-invalid={open.problem !== null}
        aria-describedby={open.problem ? problemId : undefined}
        value={open.draft}
        maxLength={CONTENT_MAX_LENGTH}
        onFocus={() => editor.update({ place: 'cell' })}
        onChange={(event) => editor.update({ draft: event.target.value, problem: null })}
        onKeyDown={handleKey}
        onBlur={(event) => {
          if (!isFormulaBar(event.relatedTarget)) grid.save();
        }}
        className="size-full bg-surface px-2 outline-2 -outline-offset-2 outline-selection aria-invalid:outline-error"
      />
      {open.problem && (
        <p
          id={problemId}
          role="alert"
          className="absolute top-full left-0 z-20 w-60 rounded-b border border-error bg-surface px-2 py-1 text-sm text-error shadow"
        >
          {t(`errors.${open.problem.code}`)}
        </p>
      )}
    </div>
  );
}
