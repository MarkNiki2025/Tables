import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export interface ToastAction {
  label: string;
  onSelect: () => void;
}

interface ToastState {
  message: string;
  action?: ToastAction;
}

type ShowToast = (message: string, action?: ToastAction) => void;

const VISIBLE_MS = 6000;
const VISIBLE_WITH_ACTION_MS = 15000;

const ToastContext = createContext<ShowToast | undefined>(undefined);

export function useToast(): ShowToast {
  const show = useContext(ToastContext);
  if (show === undefined) {
    throw new Error('useToast needs ToastProvider');
  }
  return show;
}
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const show = useCallback<ShowToast>((message: string, action?: ToastAction) => {
    setToast({ message, action });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(
      () => setToast(null),
      toast.action ? VISIBLE_WITH_ACTION_MS : VISIBLE_MS,
    );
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
          <div className="pointer-events-auto flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[10px] bg-toast px-4 py-2.5 text-on-toast">
            <p className="wrap-anywhere">{toast.message}</p>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  setToast(null);
                  toast.action?.onSelect();
                }}
                className="min-h-11 font-semibold underline underline-offset-2"
              >
                {toast.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext>
  );
}
