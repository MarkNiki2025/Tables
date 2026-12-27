import type { FunctionName } from '@gridly/shared/formula';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import type { FormulaHintContent } from '@features/sheet/grid/formulaHint';

interface FormulaHintProps {
  id: string;
  hint: FormulaHintContent;
  choice: number;
  onChoose: (name: FunctionName) => void;
}

function keepInside(popup: HTMLElement | null) {
  if (!popup) return;
  delete popup.dataset.above;
  delete popup.dataset.end;
  const boundary = popup.closest('[data-grid-viewport]')?.getBoundingClientRect();
  if (!boundary) return;
  const box = popup.getBoundingClientRect();
  if (box.bottom > boundary.bottom) popup.dataset.above = '';
  if (box.right > boundary.right) popup.dataset.end = '';
}

export function optionId(listId: string, name: FunctionName): string {
  return `${listId}-${name}`;
}

export function FormulaHint({ id, hint, choice, onChoose }: FormulaHintProps) {
  const { t } = useTranslation();
  return (
    <div
      ref={(popup) => keepInside(popup)}
      data-formula-hint
      onMouseDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      className="absolute top-full left-0 z-40 w-max max-w-72 rounded border border-control-line bg-surface py-1 text-left text-sm font-normal text-ink not-italic shadow-lg data-above:top-auto data-above:bottom-full data-end:right-0 data-end:left-auto"
    >
      {hint.kind === 'names' ? (
        <ul id={id} role="listbox" aria-label={t('formula.functions')}>
          {hint.names.map((name, index) => (
            <li
              key={name}
              id={optionId(id, name)}
              role="option"
              aria-selected={index === choice}
              onClick={() => onChoose(name)}
              className="min-w-32 cursor-pointer px-3 py-1 hover:bg-highlight aria-selected:bg-highlight"
            >
              {name}
            </li>
          ))}
        </ul>
      ) : (
        <p id={id} role="status" className="px-3 py-1 whitespace-normal">
          {hint.name}(
          {hint.parameters.map(({ name, number, optional, repeats, current }, index) => {
            const label = `${t(`formula.parameters.${name}`)}${number ?? ''}`;
            const text = repeats ? `${label}${hint.separator}…` : label;
            return (
              <Fragment key={index}>
                {index > 0 && hint.separator}
                <span className={current ? 'font-bold' : 'text-quiet'}>
                  {optional ? `[${text}]` : text}
                </span>
              </Fragment>
            );
          })}
          )
        </p>
      )}
    </div>
  );
}
