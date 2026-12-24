import {
  NAME_MAX_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  toFieldErrors,
  type FieldError,
  type FieldErrorCode,
  type User,
} from '@gridly/shared/contracts';
import type { UseMutationResult } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, errorCodeOf } from '../../../entities/http';

type FieldName = 'name' | 'email' | 'password';

type ParseResult<T> =
  { success: true; data: T } | { success: false; error: Parameters<typeof toFieldErrors>[0] };

export interface CredentialsField {
  name: FieldName;
  autoComplete: string;
  hint?: FieldErrorCode;
}

interface CredentialsFormProps<T> {
  fields: readonly CredentialsField[];
  parse: (values: Record<string, unknown>) => ParseResult<T>;
  mutation: UseMutationResult<User, Error, T>;
  submitLabel: string;
}

const INPUT_TYPES: Record<FieldName, string> = {
  name: 'text',
  email: 'email',
  password: 'password',
};

const LENGTH_LIMITS: Partial<Record<FieldName, Partial<Record<FieldErrorCode, number>>>> = {
  name: { TOO_LONG: NAME_MAX_LENGTH },
  password: { TOO_SHORT: PASSWORD_MIN_LENGTH, TOO_LONG: PASSWORD_MAX_LENGTH },
};

const NO_ERRORS: FieldError[] = [];

export function CredentialsForm<T>({
  fields,
  parse,
  mutation,
  submitLabel,
}: CredentialsFormProps<T>) {
  const { t } = useTranslation();
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [inputErrors, setInputErrors] = useState(NO_ERRORS);

  const fieldErrors = inputErrors.length > 0 ? inputErrors : serverFieldErrors(mutation.error);
  const errorCodes = new Map(fieldErrors.map(({ path, code }) => [path, code]));
  const firstInvalid = fields.find(({ name }) => errorCodes.has(name))?.name;

  useEffect(() => {
    if (firstInvalid === undefined) return;
    form.current?.querySelector<HTMLInputElement>(`[name="${firstInvalid}"]`)?.focus();
  }, [fieldErrors, firstInvalid]);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending) return;

    const result = parse(Object.fromEntries(new FormData(event.currentTarget)));
    if (!result.success) {
      mutation.reset();
      setInputErrors(toFieldErrors(result.error));
      return;
    }
    setInputErrors(NO_ERRORS);
    mutation.mutate(result.data);
  }

  return (
    <form ref={form} noValidate onSubmit={submit}>
      <div className="cells">
        {fields.map(({ name, autoComplete, hint }) => {
          const errorCode = errorCodes.get(name);
          const noteCode = errorCode ?? hint;
          const inputId = `${id}-${name}`;
          const noteId = `${inputId}-note`;

          return (
            <div className="cell-row" key={name}>
              <label htmlFor={inputId}>{t(`fields.${name}`)}</label>
              <div className="cell">
                <input
                  id={inputId}
                  name={name}
                  type={INPUT_TYPES[name]}
                  autoComplete={autoComplete}
                  aria-invalid={errorCode !== undefined}
                  aria-describedby={noteCode && noteId}
                />
                {noteCode && (
                  <p id={noteId} className={errorCode ? 'error-text' : 'hint'}>
                    {t(`fieldErrors.${noteCode}`, { limit: LENGTH_LIMITS[name]?.[noteCode] })}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {mutation.isError && firstInvalid === undefined && (
        <p role="alert" className="error-text">
          {t(`errors.${errorCodeOf(mutation.error)}`)}
        </p>
      )}
      <button type="submit" className="primary" aria-disabled={mutation.isPending}>
        {submitLabel}
      </button>
    </form>
  );
}

function serverFieldErrors(error: Error | null): FieldError[] {
  if (error instanceof ApiError && error.response.code === 'VALIDATION_FAILED') {
    return error.response.params.fields;
  }
  return NO_ERRORS;
}
