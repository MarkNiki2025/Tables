import type { SheetSummary } from '@gridly/shared/contracts';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Button } from '@components/Button';
import { Input } from '@components/Input';
import { useToast } from '@components/Toast';
import { errorCodeOf } from '@entities/http';
import {
  useCreateSheet,
  useDeleteSheet,
  useRenameSheet,
  useSheets,
} from '@entities/sheet/hooks/useSheets';
import { SignOutButton } from '@features/auth/components/SignOutButton';
import { DeleteSheetDialog } from './components/DeleteSheetDialog';
import { SheetCard } from './components/SheetCard';
import { SheetNameDialog } from './components/SheetNameDialog';

type OpenDialog = { kind: 'create' } | { kind: 'rename' | 'delete'; sheet: SheetSummary };

export function SheetsPage() {
  const { t } = useTranslation();
  const showToast = useToast();
  const navigate = useNavigate();
  const title = useRef<HTMLHeadingElement>(null);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [query, setQuery] = useState('');
  const sheets = useSheets();
  const createSheet = useCreateSheet();
  const renameSheet = useRenameSheet();
  const deleteSheet = useDeleteSheet();

  function openDialog(next: OpenDialog) {
    createSheet.reset();
    renameSheet.reset();
    deleteSheet.reset();
    setDialog(next);
  }

  function closeDialog() {
    flushSync(() => setDialog(null));
    const focusIsLost = document.activeElement === document.body;
    if (focusIsLost) title.current?.focus();
  }

  function finish(message: string) {
    closeDialog();

    showToast(message);
  }

  function finishIfSheetIsUnavailable(error: Error) {
    const code = errorCodeOf(error);
    if (code === 'FORBIDDEN' || code === 'NOT_FOUND') finish(t(`errors.${code}`));
  }

  function submitRename(sheet: SheetSummary, name: string) {
    if (name === sheet.name) {
      closeDialog();
      return;
    }
    renameSheet.mutate(
      { id: sheet.id, name },
      {
        onSuccess: () => finish(t('sheets.renamed', { name })),
        onError: finishIfSheetIsUnavailable,
      },
    );
  }

  const wanted = query.trim().toLocaleLowerCase();
  const shownSheets = (sheets.data ?? []).filter(({ name }) =>
    name.toLocaleLowerCase().includes(wanted),
  );

  return (
    <main className="max-w-5xl">
      <title>{`${t('sheets.title')} – Gridly`}</title>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 ref={title} tabIndex={-1} className="outline-none">
          {t('sheets.title')}
        </h1>
        <div className="flex flex-wrap items-start gap-2">
          <Button variant="primary" onClick={() => openDialog({ kind: 'create' })}>
            <span aria-hidden="true">+</span>
            {t('sheets.create')}
          </Button>
          <Button onClick={() => void navigate('/import')}>{t('csv.import.title')}</Button>
          <SignOutButton />
        </div>
      </div>

      {sheets.isPending && <p role="status">{t('common.loading')}</p>}
      {sheets.isError && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert">{t(`errors.${errorCodeOf(sheets.error)}`)}</p>
          <Button loading={sheets.isFetching} onClick={() => void sheets.refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      )}
      {sheets.data?.length === 0 && <p>{t('sheets.empty')}</p>}
      {sheets.data && sheets.data.length > 0 && (
        <div className="max-w-sm">
          <Input
            type="search"
            label={t('sheets.search')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              event.preventDefault();
              setQuery('');
            }}
          />
          <p role="status" className="mt-2 empty:mt-0">
            {shownSheets.length === 0 ? t('sheets.notFound', { query: query.trim() }) : ''}
          </p>
        </div>
      )}
      {shownSheets.length > 0 && (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shownSheets.map((sheet) => (
            <li key={sheet.id}>
              <SheetCard
                sheet={sheet}
                now={sheets.dataUpdatedAt}
                onRename={() => openDialog({ kind: 'rename', sheet })}
                onDelete={() => openDialog({ kind: 'delete', sheet })}
              />
            </li>
          ))}
        </ul>
      )}

      {dialog?.kind === 'create' && (
        <SheetNameDialog
          title={t('sheets.create')}
          submitLabel={t('sheets.createSubmit')}
          busy={createSheet.isPending}
          error={createSheet.error}
          onSubmit={(name) =>
            createSheet.mutate(
              { name },
              {
                onSuccess: () => {
                  setQuery('');
                  finish(t('sheets.created', { name }));
                },
              },
            )
          }
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'rename' && (
        <SheetNameDialog
          title={t('sheets.renameTitle')}
          submitLabel={t('sheets.rename')}
          initialName={dialog.sheet.name}
          busy={renameSheet.isPending}
          error={renameSheet.error}
          onSubmit={(name) => submitRename(dialog.sheet, name)}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteSheetDialog
          name={dialog.sheet.name}
          busy={deleteSheet.isPending}
          error={deleteSheet.error}
          onConfirm={() =>
            deleteSheet.mutate(dialog.sheet.id, {
              onSuccess: () => finish(t('sheets.deleted', { name: dialog.sheet.name })),
              onError: finishIfSheetIsUnavailable,
            })
          }
          onClose={closeDialog}
        />
      )}
    </main>
  );
}
