import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';

export interface ToastAction {
  label: string;
  onSelect: () => void;
}

export interface ToastOptions {
  key?: string;
  keep?: boolean;
  onClose?: () => void;
  onDismiss?: () => void;
}

interface ToastState {
  id: number;
  shown: number;
  message: string;
  action?: ToastAction;
  options: ToastOptions;
}

type ShowToast = (message: string, action?: ToastAction, options?: ToastOptions) => void;

const VISIBLE_MS = 6000;
const VISIBLE_WITH_ACTION_MS = 15000;
const ANNOUNCE_AFTER_MS = 500;

interface ToastControls {
  show: ShowToast;
  dismiss: (key: string) => void;
}

const ToastContext = createContext<ToastControls | undefined>(undefined);

export function useToast(): ShowToast {
  return useToastControls().show;
}

export function useDismissToast(): (key: string) => void {
  return useToastControls().dismiss;
}

function useToastControls(): ToastControls {
  const controls = useContext(ToastContext);
  if (controls === undefined) {
    throw new Error('useToast needs ToastProvider');
  }
  return controls;
}

function Toast({ toast, onClose }: { toast: ToastState; onClose: (id: number) => void }) {
  const { t } = useTranslation();
  const { id, shown, message, action } = toast;
  const [focused, setFocused] = useState(false);
  const [pointed, setPointed] = useState(false);
  const paused = focused || pointed;
  const dismiss = () => {
    onClose(id);
    toast.options.onDismiss?.();
  };

  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => onClose(id), action ? VISIBLE_WITH_ACTION_MS : VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [id, shown, action, paused, onClose]);

  return (
    <li
      className="pointer-events-auto flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[10px] bg-toast py-1 pr-1 pl-4 text-on-toast"
      onMouseEnter={() => setPointed(true)}
      onMouseLeave={() => setPointed(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) setFocused(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') dismiss();
      }}
    >
      <p className="wrap-anywhere py-1.5">{message}</p>
      <div className="ml-auto flex items-center gap-1">
        {action && (
          <button
            type="button"
            onClick={() => {
              onClose(id);
              action.onSelect();
            }}
            className="min-h-11 px-2 font-semibold underline underline-offset-2"
          >
            {action.label}
          </button>
        )}
        <button
          type="button"
          aria-label={t('toast.close')}
          onClick={dismiss}
          className="flex size-11 items-center justify-center rounded-md text-lg leading-none"
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>
    </li>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastState[]>([]);
  const [announced, setAnnounced] = useState('');
  const nextId = useRef(0);
  const shownToasts = useRef(toasts);
  shownToasts.current = toasts;

  const show = useCallback<ShowToast>((message, action, options = {}) => {
    const id = nextId.current++;
    setToasts((shown) => {
      const keyed =
        options.key === undefined
          ? undefined
          : shown.find(({ options: { key } }) => key === options.key);
      if (keyed) {
        return shown.map((toast) =>
          toast === keyed ? { ...toast, shown: id, message, action, options } : toast,
        );
      }
      return [
        ...(action ? shown : shown.filter((toast) => toast.action || toast.options.keep)),
        { id, shown: id, message, action, options },
      ];
    });
  }, []);

  const close = useCallback((id: number) => {
    const closed = shownToasts.current.find((toast) => toast.id === id);
    if (!closed) return;
    shownToasts.current = shownToasts.current.filter((toast) => toast !== closed);
    setToasts((shown) => shown.filter((toast) => toast.id !== id));
    closed.options.onClose?.();
  }, []);

  const dismiss = useCallback(
    (key: string) => {
      const keyed = shownToasts.current.find((toast) => toast.options.key === key);
      if (keyed) close(keyed.id);
      else setToasts((shown) => shown.filter((toast) => toast.options.key !== key));
    },
    [close],
  );
  const controls = useMemo(() => ({ show, dismiss }), [show, dismiss]);

  const latest = toasts.at(-1);
  const latestMessage = latest?.message ?? '';
  const latestShown = latest?.shown;
  useEffect(() => {
    if (latestShown === undefined) return;
    const timer = setTimeout(() => setAnnounced(latestMessage), ANNOUNCE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [latestMessage, latestShown]);

  return (
    <ToastContext value={controls}>
      {children}
      <p aria-live="polite" data-toast-announcer className="sr-only">
        {announced}
      </p>
      <div className="pointer-events-none fixed inset-x-4 bottom-4 z-20 flex justify-center">
        <ul className="flex max-h-[40dvh] flex-col items-center gap-2 overflow-y-auto">
          {toasts.map((toast) => (
            <Toast key={toast.id} toast={toast} onClose={close} />
          ))}
        </ul>
      </div>
    </ToastContext>
  );
}
