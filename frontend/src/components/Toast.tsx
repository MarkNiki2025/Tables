import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

type ShowToast = (message: string) => void;

const VISIBLE_MS = 6000;

const ToastContext = createContext<ShowToast | undefined>(undefined);

export function useToast(): ShowToast {
  const show = useContext(ToastContext);
  if (show === undefined) {
    throw new Error('useToast needs ToastProvider');
  }
  return show;
}
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ message: string } | null>(null);
  const show = useCallback<ShowToast>((message: string) => {
    setToast({ message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <ToastContext value={show}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-4 z-20 flex justify-center"
      >
        {toast && (
          <p className="rounded-[10px] bg-toast px-4 py-2.5 text-on-toast wrap-anywhere">
            {toast.message}
          </p>
        )}
      </div>
    </ToastContext>
  );
}
