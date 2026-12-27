import { CONTENT_MAX_LENGTH } from '@gridly/shared/document';
import { useCallback, useSyncExternalStore, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { handleEditorKey } from '@features/sheet/hooks/editorKeys';
import type { Grid } from '@features/sheet/hooks/useGrid';

interface CellInputProps {
  grid: Grid;
  label: string;
  problemId: string;
}

export function isFormulaBar(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-formula-bar]') !== null;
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

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    event.stopPropagation();
    handleEditorKey(grid, event, open?.mode === 'typing');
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
