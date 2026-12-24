import {
  createSheetRequestSchema,
  SHEET_NAME_MAX_LENGTH,
  toFieldErrors,
  type FieldErrorCode,
} from '@gridly/shared/contracts';
import { useRef, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@components/Button';
import { Dialog } from '@components/Dialog';
import { Input } from '@components/Input';
import { errorCodeOf } from '@entities/http';

interface SheetNameDialogProps {
  title: string;
  submitLabel: string;
  initialName?: string;
  busy: boolean;
  error: Error | null;
  onSubmit: (name: string) => void;
  onClose: () => void;
}

export function SheetNameDialog({
  title,
  submitLabel,
  initialName = '',
  busy,
  error,
  onSubmit,
  onClose,
}: SheetNameDialogProps) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState<FieldErrorCode>();

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const result = createSheetRequestSchema.safeParse({ name: input.current?.value });
    setInvalid(result.success ? undefined : toFieldErrors(result.error)[0]?.code);
    if (result.success) onSubmit(result.data.name);
    else input.current?.focus();
  }

  return (
    <Dialog title={title} busy={busy} onClose={onClose}>
      <form noValidate onSubmit={submit} className="grid grid-cols-1 gap-4">
        <Input
          ref={input}
          label={t('sheets.name')}
          name="name"
          autoComplete="off"
          defaultValue={initialName}
          onFocus={(event) => event.currentTarget.select()}
          error={invalid && t(`fieldErrors.${invalid}`, { limit: SHEET_NAME_MAX_LENGTH })}
        />
        {error && !invalid && (
          <p role="alert" className="text-sm text-error">
            {t(`errors.${errorCodeOf(error)}`)}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" loading={busy}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
