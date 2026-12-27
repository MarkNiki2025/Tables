import {
  cloneElement,
  useEffect,
  useId,
  useState,
  type FocusEvent,
  type ReactElement,
} from 'react';

const WINDOW_MARGIN = 4;

let hideOpenTooltip: (() => void) | null = null;

interface TooltipProps {
  text: string;
  letsClicksThrough?: boolean;
  children: ReactElement<{ 'aria-describedby'?: string }>;
}

function placeByAnchor(tooltip: HTMLElement | null) {
  const anchor = tooltip?.parentElement;
  if (!tooltip || !anchor) return;
  const around = anchor.getBoundingClientRect();
  const { width, height } = tooltip.getBoundingClientRect();
  const viewport = document.documentElement;
  const centered = around.left + (around.width - width) / 2;
  const rightmost = viewport.clientWidth - width - WINDOW_MARGIN;
  const fitsBelow = around.bottom + height <= viewport.clientHeight;
  tooltip.style.left = `${Math.max(WINDOW_MARGIN, Math.min(centered, rightmost))}px`;
  tooltip.style.top = `${fitsBelow ? around.bottom : around.top - height}px`;
}

export function Tooltip({ text, letsClicksThrough = false, children }: TooltipProps) {
  const tooltipId = useId();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!shown) return;
    const hide = () => setShown(false);
    hideOpenTooltip?.();
    hideOpenTooltip = hide;
    const hideOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide();
    };
    document.addEventListener('keydown', hideOnEscape, true);
    document.addEventListener('scroll', hide, true);
    return () => {
      if (hideOpenTooltip === hide) hideOpenTooltip = null;
      document.removeEventListener('keydown', hideOnEscape, true);
      document.removeEventListener('scroll', hide, true);
    };
  }, [shown]);

  return (
    <span
      className="inline-flex"
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') setShown(true);
      }}
      onPointerLeave={() => setShown(false)}
      onPointerDown={() => setShown(false)}
      onFocus={(event: FocusEvent) => {
        if (event.target.matches(':focus-visible')) setShown(true);
      }}
      onBlur={() => setShown(false)}
    >
      {cloneElement(children, { 'aria-describedby': shown ? tooltipId : undefined })}
      {shown && (
        <span
          ref={placeByAnchor}
          id={tooltipId}
          role="tooltip"
          className={`fixed z-50 py-1 ${letsClicksThrough ? 'pointer-events-none' : ''}`}
        >
          <span className="block w-max max-w-60 rounded-md bg-toast px-2 py-1 text-left text-xs font-medium text-on-toast shadow-lg">
            {text}
          </span>
        </span>
      )}
    </span>
  );
}
