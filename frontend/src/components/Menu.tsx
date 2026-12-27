import { EllipsisVertical } from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { Tooltip } from './Tooltip';

export interface MenuItem {
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

interface MenuListProps {
  id?: string;
  label: string;
  items: readonly MenuItem[];
  onClose: () => void;
  listRef: RefObject<HTMLDivElement | null>;
  className: string;
  style?: CSSProperties;
}

export function focusMenuItem(list: HTMLElement | null, index: number) {
  const options = [...(list?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
  options.at(index % options.length)?.focus();
}

export function MenuList({ id, label, items, onClose, listRef, className, style }: MenuListProps) {
  function handleKey(event: KeyboardEvent, index: number) {
    const actions: Partial<Record<string, () => void>> = {
      ArrowDown: () => focusMenuItem(listRef.current, index + 1),
      ArrowUp: () => focusMenuItem(listRef.current, index - 1),
      Home: () => focusMenuItem(listRef.current, 0),
      End: () => focusMenuItem(listRef.current, -1),
      Escape: onClose,
      Tab: onClose,
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  }

  return (
    <div ref={listRef} id={id} role="menu" aria-label={label} className={className} style={style}>
      {items.map(({ label: itemLabel, danger = false, disabled = false, onSelect }, index) => (
        <button
          key={itemLabel}
          type="button"
          role="menuitem"
          tabIndex={-1}
          aria-disabled={disabled}
          onKeyDown={(event) => handleKey(event, index)}
          onClick={() => {
            if (disabled) return;
            onClose();
            onSelect();
          }}
          className={`block min-h-9 w-full rounded-md px-3 text-left whitespace-nowrap hover:bg-highlight focus:bg-highlight focus-visible:outline-offset-0 aria-disabled:cursor-default aria-disabled:text-quiet aria-disabled:hover:bg-transparent ${danger ? 'text-error' : ''}`}
        >
          {itemLabel}
        </button>
      ))}
    </div>
  );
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
    if (open) focusMenuItem(list.current, 0);
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div
      tabIndex={-1}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      className="relative shrink-0 outline-none"
    >
      <Tooltip text={label}>
        <button
          ref={trigger}
          type="button"
          aria-label={label}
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
          <EllipsisVertical aria-hidden="true" className="size-5" />
        </button>
      </Tooltip>
      {open && (
        <MenuList
          id={menuId}
          label={label}
          items={items}
          onClose={close}
          listRef={list}
          className="absolute top-full right-0 z-10 rounded-[10px] border border-control-line bg-surface p-1 shadow-lg"
        />
      )}
    </div>
  );
}
