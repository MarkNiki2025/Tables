import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';

interface DialogProps {
  title: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}

export function Dialog({ title, busy = false, onClose, children }: DialogProps) {
  const titleId = useId();
  const element = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = element.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={element}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy && event.target === event.currentTarget) onClose();
      }}
      onClose={(event) => {
        if (!event.currentTarget.open) onClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-card border border-line bg-surface p-5 text-ink backdrop:bg-black/45 sm:p-6"
    >
      <h2 id={titleId} className="mb-4 text-lg font-bold wrap-anywhere">
        {title}
      </h2>
      {children}
    </dialog>
  );
}
