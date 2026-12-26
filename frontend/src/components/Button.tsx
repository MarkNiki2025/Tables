import type { ComponentProps } from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'danger';

interface ButtonProps extends Omit<ComponentProps<'button'>, 'className'> {
  variant?: ButtonVariant;
  loading?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'border-transparent bg-accent font-semibold text-on-accent not-disabled:not-aria-disabled:hover:bg-accent-hover',
  danger:
    'border-transparent bg-error font-semibold text-on-error not-disabled:not-aria-disabled:hover:bg-error-hover',
  secondary:
    'border-control-line bg-surface font-medium text-ink not-disabled:not-aria-disabled:hover:border-accent',
};

export function Button({
  variant = 'secondary',
  loading = false,
  type = 'button',
  onClick,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      aria-disabled={loading || undefined}
      onClick={loading ? (event) => event.preventDefault() : onClick}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-4 py-2 disabled:cursor-not-allowed disabled:opacity-60 aria-pressed:border-accent aria-pressed:bg-highlight aria-disabled:cursor-progress aria-disabled:opacity-60 ${VARIANT_CLASSES[variant]}`}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
        />
      )}
      {children}
    </button>
  );
}
