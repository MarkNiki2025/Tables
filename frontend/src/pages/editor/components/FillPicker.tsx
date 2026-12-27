import { FILL_COLORS, type CellFormat } from '@gridly/shared/contracts';
import { Ban, PaintBucket } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@components/Button';
import { Tooltip } from '@components/Tooltip';
import { FILL_CLASSES } from '@features/sheet/utils/formatClasses';

type Fill = CellFormat['fill'];

const CHOICES: Fill[] = [undefined, ...FILL_COLORS];

interface FillPickerProps {
  current: Fill;
  onSelect: (fill: Fill) => void;
}

export function FillPicker({ current, onSelect }: FillPickerProps) {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const items = () => [
    ...(root.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []),
  ];
  const focusItem = (index: number) => {
    const all = items();
    all.at(index % all.length)?.focus();
  };

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }, [open]);

  function close() {
    setOpen(false);
    root.current?.querySelector('button')?.focus();
  }

  function handleKey(event: KeyboardEvent, index: number) {
    const moves: Partial<Record<string, number>> = {
      ArrowRight: index + 1,
      ArrowDown: index + 1,
      ArrowLeft: index - 1,
      ArrowUp: index - 1,
      Home: 0,
      End: -1,
    };
    const next = moves[event.key];
    if (next === undefined && event.key !== 'Escape' && event.key !== 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
    if (next === undefined) close();
    else focusItem(next);
  }

  return (
    <div
      ref={root}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      className="relative"
    >
      <Tooltip text={t('format.fill')}>
        <Button
          aria-label={t('format.fill')}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((shown) => !shown)}
        >
          <PaintBucket aria-hidden="true" className="size-5" />
        </Button>
      </Tooltip>
      {open && (
        <div
          role="menu"
          aria-label={t('format.fill')}
          className="absolute top-full right-0 z-40 mt-1 grid w-max grid-cols-3 gap-1 rounded-lg border border-line bg-surface p-2 shadow-lg"
        >
          {CHOICES.map((fill, index) => {
            const label = fill ? t(`format.colors.${fill}`) : t('format.noFill');
            return (
              <Tooltip key={fill ?? 'none'} text={label} letsClicksThrough>
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={fill === current}
                  aria-label={label}
                  tabIndex={-1}
                  onKeyDown={(event) => handleKey(event, index)}
                  onClick={() => {
                    close();
                    onSelect(fill);
                  }}
                  className={`flex size-9 items-center justify-center rounded-md border border-control-line aria-checked:border-2 aria-checked:border-accent ${fill ? FILL_CLASSES[fill] : ''}`}
                >
                  {!fill && <Ban aria-hidden="true" className="size-5 text-quiet" />}
                </button>
              </Tooltip>
            );
          })}
        </div>
      )}
    </div>
  );
}
