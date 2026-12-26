import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { focusMenuItem, MenuList, type MenuItem } from './Menu';

interface ContextMenuProps {
  label: string;
  items: readonly MenuItem[];
  at: { x: number; y: number };
  onClose: () => void;
}

export function ContextMenu({ label, items, at, onClose }: ContextMenuProps) {
  const list = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState(at);

  useLayoutEffect(() => {
    const menu = list.current?.getBoundingClientRect();
    if (!menu) return;
    const { clientWidth, clientHeight } = document.documentElement;
    setPlace({
      x: Math.max(0, Math.min(at.x, clientWidth - menu.width)),
      y: Math.max(0, Math.min(at.y, clientHeight - menu.height)),
    });
  }, [at]);

  useEffect(() => {
    focusMenuItem(list.current, 0);
  }, []);

  return (
    <div
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onClose();
      }}
    >
      <MenuList
        label={label}
        items={items}
        onClose={onClose}
        listRef={list}
        style={{ left: place.x, top: place.y }}
        className="fixed z-40 rounded-[10px] border border-control-line bg-surface p-1 shadow-lg"
      />
    </div>
  );
}
