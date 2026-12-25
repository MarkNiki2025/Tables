import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export interface ToastAction {
  label: string;
  onSelect: () => void;
}

interface ToastState {
  id: number;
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

function Toast({ toast, onClose }: { toast: ToastState; onClose: (id: number) => void }) {
  const { id, message, action } = toast;

  useEffect(() => {
    const timer = setTimeout(() => onClose(id), action ? VISIBLE_WITH_ACTION_MS : VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [id, action, onClose]);

  return (
    <li className="pointer-events-auto flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[10px] bg-toast px-4 py-2.5 text-on-toast">
      <p className="wrap-anywhere">{message}</p>
      {action && (
        <button
          type="button"
          onClick={() => {
            onClose(id);
            action.onSelect();
          }}
          className="min-h-11 font-semibold underline underline-offset-2"
        >
          {action.label}
        </button>
      )}
    </li>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastState[]>([]);
  const nextId = useRef(0);

  const show = useCallback<ShowToast>((message: string, action?: ToastAction) => {
    const id = nextId.current++;
    setToasts((shown) => [
      ...(action ? shown : shown.filter((toast) => toast.action)),
      { id, message, action },
    ]);
  }, []);

  const close = useCallback((id: number) => {
    setToasts((shown) => shown.filter((toast) => toast.id !== id));
  }, []);

  return (
    <ToastContext value={show}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-4 z-20 flex justify-center"
      >
        <ul className="flex flex-col items-center gap-2">
          {toasts.map((toast) => (
            <Toast key={toast.id} toast={toast} onClose={close} />
          ))}
        </ul>
      </div>
    </ToastContext>
  );
}
