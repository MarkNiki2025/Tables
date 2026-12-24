import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

export interface MenuItem {
  label: string;
  danger?: boolean;
  onSelect: () => void;
}

interface MenuProps {
  label: string;
  items: readonly MenuItem[];
}

export function Menu({ label, items }: MenuProps) {
  const menuId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (open) focusItem(0);
  }, [open]);

  function focusItem(index: number) {
    const options = [...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    options.at(index % options.length)?.focus();
  }

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  function handleKey(event: KeyboardEvent, index: number) {
    const actions: Partial<Record<string, () => void>> = {
      ArrowDown: () => focusItem(index + 1),
      ArrowUp: () => focusItem(index - 1),
      Home: () => focusItem(0),
      End: () => focusItem(-1),
      Escape: close,
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  }

  return (
    <div
      tabIndex={-1}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      className="relative shrink-0 outline-none"
    >
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown') return;
          event.preventDefault();
          setOpen(true);
        }}
        className="grid size-9 place-items-center rounded-lg text-quiet hover:text-ink aria-expanded:text-ink"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 fill-current">
          <path d="M12 4a2 2 0 1 1 0 4 2 2 0 0 1 0-4Zm0 6a2 2 0 1 1 0 4 2 2 0 0 1 0-4Zm0 6a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z" />
        </svg>
      </button>
      {open && (
        <div
          ref={list}
          id={menuId}
          role="menu"
          aria-label={label}
          className="absolute top-full right-0 z-10 rounded-[10px] border border-control-line bg-surface p-1 shadow-lg"
        >
          {items.map(({ label: itemLabel, danger = false, onSelect }, index) => (
            <button
              key={itemLabel}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onKeyDown={(event) => handleKey(event, index)}
              onClick={() => {
                close();
                onSelect();
              }}
              className={`block min-h-9 w-full rounded-md px-3 text-left whitespace-nowrap hover:bg-highlight focus:bg-highlight focus-visible:outline-offset-0 ${danger ? 'text-error' : ''}`}
            >
              {itemLabel}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
