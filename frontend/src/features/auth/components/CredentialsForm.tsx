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
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@components/Button';
import { Input } from '@components/Input';
import { ApiError, errorCodeOf } from '@entities/http';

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
  defaultValues?: Partial<Record<FieldName, string>>;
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
  defaultValues,
}: CredentialsFormProps<T>) {
  const { t } = useTranslation();
  const form = useRef<HTMLFormElement>(null);
  const [inputErrors, setInputErrors] = useState(NO_ERRORS);
  const [passwordVisible, setPasswordVisible] = useState(false);

  const fieldErrors = inputErrors.length > 0 ? inputErrors : serverFieldErrors(mutation.error);
  const errorCodes = new Map(fieldErrors.map(({ path, code }) => [path, code]));
  const firstInvalid = fields.find(({ name }) => errorCodes.has(name))?.name;

  useEffect(() => {
    if (firstInvalid === undefined) return;
    form.current?.querySelector<HTMLInputElement>(`[name="${firstInvalid}"]`)?.focus();
  }, [fieldErrors, firstInvalid]);

  function noteText(name: FieldName, code: FieldErrorCode | undefined) {
    if (code === undefined) return undefined;
    return t(`fieldErrors.${code}`, { limit: LENGTH_LIMITS[name]?.[code] });
  }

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
    <form ref={form} noValidate onSubmit={submit} className="grid grid-cols-1 gap-4">
      {fields.map(({ name, autoComplete, hint }) => (
        <Input
          key={name}
          label={t(`fields.${name}`)}
          name={name}
          type={name === 'password' && passwordVisible ? 'text' : INPUT_TYPES[name]}
          autoComplete={autoComplete}
          defaultValue={defaultValues?.[name]}
          hint={noteText(name, hint)}
          error={noteText(name, errorCodes.get(name))}
          trailing={
            name === 'password' && (
              <button
                type="button"
                aria-label={t(passwordVisible ? 'auth.hidePassword' : 'auth.showPassword')}
                onClick={() => setPasswordVisible(!passwordVisible)}
                className="self-stretch rounded-lg px-3 -outline-offset-2 text-sm font-semibold text-accent"
              >
                {t(passwordVisible ? 'auth.hide' : 'auth.show')}
              </button>
            )
          }
        />
      ))}
      {mutation.isError && firstInvalid === undefined && (
        <p role="alert" className="text-sm text-error">
          {t(`errors.${errorCodeOf(mutation.error)}`)}
        </p>
      )}
      <Button type="submit" variant="primary" loading={mutation.isPending}>
        {submitLabel}
      </Button>
    </form>
  );
}

function serverFieldErrors(error: Error | null): FieldError[] {
  if (error instanceof ApiError && error.response.code === 'VALIDATION_FAILED') {
    return error.response.params.fields;
  }
  return NO_ERRORS;
}
