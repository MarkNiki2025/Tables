import { useEffect, useRef } from 'react';
import { focusMenuItem, MenuList, type MenuItem } from './Menu';

interface ContextMenuProps {
  label: string;
  items: readonly MenuItem[];
  at: { x: number; y: number };
  onClose: () => void;
}

export function ContextMenu({ label, items, at, onClose }: ContextMenuProps) {
  const list = useRef<HTMLDivElement>(null);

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
        style={{ left: at.x, top: at.y }}
        className="fixed z-40 rounded-[10px] border border-control-line bg-surface p-1 shadow-lg"
      />
    </div>
  );
}
