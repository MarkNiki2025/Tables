import { useId, type ComponentProps, type ReactNode } from 'react';

interface InputProps extends Omit<ComponentProps<'input'>, 'id' | 'className'> {
  label: string;
  hint?: string;
  error?: string;
  trailing?: ReactNode;
}

export function Input({ label, hint, error, trailing, ...rest }: InputProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const invalid = error !== undefined;
  const note = error ?? hint;

  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs text-quiet uppercase">
        {label}
      </label>
      <div
        className={`flex min-h-11 items-center rounded-lg border bg-surface has-[input:disabled]:opacity-60 has-[input:focus]:outline-2 has-[input:focus]:-outline-offset-1 has-[input:focus]:outline-selection ${invalid ? 'border-error' : 'border-control-line'}`}
      >
        <input
          {...rest}
          id={id}
          aria-invalid={invalid}
          aria-describedby={note === undefined ? undefined : noteId}
          className="min-w-0 flex-1 self-stretch rounded-lg bg-transparent px-3 outline-none"
        />
        {trailing}
      </div>
      {note !== undefined && (
        <p id={noteId} className={`mt-1 text-sm ${invalid ? 'text-error' : 'text-quiet'}`}>
          {note}
        </p>
      )}
    </div>
  );
}
