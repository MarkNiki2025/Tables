import {
  CSV_DELIMITERS,
  CSV_ENCODINGS,
  CSV_FILE_NAME_MAX_LENGTH,
  csvDelimiterSchema,
  csvEncodingSchema,
  SHEET_NAME_MAX_LENGTH,
  sheetNameSchema,
} from '@gridly/shared/contracts';
import { useId, useState, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { Button } from '@components/Button';
import { Input } from '@components/Input';
import { Select } from '@components/Select';
import { errorCodeOf, errorParamsOf } from '@entities/http';
import { useImportSheet } from '@entities/sheet/hooks/useSheets';
import { PreviewTable } from '@/features/csv/components/PreviewTable';
import { useCsvPreview } from '@/features/csv/hooks/useCsvPreview';
import type { CsvChoice } from '@/features/csv/services/parseCsv';
import { localeOf } from '@i18n/index';

const AUTOMATIC: CsvChoice = { encoding: null, delimiter: null };

const ENCODING_NAMES = {
  'utf-8': 'UTF-8',
  'utf-16le': 'UTF-16 LE',
  'utf-16be': 'UTF-16 BE',
  'windows-1251': 'Windows-1251',
};

function visible(fileName: string): string {
  return fileName.replace(/\p{Cc}/gu, ' ').trim();
}

function sheetNameFrom(fileName: string): string {
  return visible(fileName)
    .replace(/\.[^.]*$/, '')
    .trim()
    .slice(0, SHEET_NAME_MAX_LENGTH)
    .trim();
}

export function ImportPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const fileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [choice, setChoice] = useState(AUTOMATIC);
  const { preview, reading } = useCsvPreview(file, choice);
  const importSheet = useImportSheet();
  const locale = localeOf(i18n.language);
  const nameIsValid = sheetNameSchema.safeParse(name).success;
  const ready = !reading && preview?.ok === true && nameIsValid;

  function chooseFile(chosen: File | null) {
    importSheet.reset();
    setFile(chosen);
    setName(chosen ? sheetNameFrom(chosen.name) : '');
    setChoice(AUTOMATIC);
  }

  function change(next: Partial<CsvChoice>) {
    importSheet.reset();
    setChoice((current) => ({ ...current, ...next }));
  }

  function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (!file || !ready) return;
    const query = {
      name: name.trim(),
      fileName: visible(file.name).slice(0, CSV_FILE_NAME_MAX_LENGTH).trim() || 'import.csv',
      encoding: preview.encoding,
      delimiter: preview.delimiter,
    };
    importSheet.mutate(
      { query, file },
      { onSuccess: (sheet) => void navigate(`/sheets/${sheet.id}`) },
    );
  }

  return (
    <main className="max-w-5xl">
      <title>{`${t('csv.import.title')} – Gridly`}</title>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>{t('csv.import.title')}</h1>
        <Link to="/">{t('editor.back')}</Link>
      </div>
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <div>
          <label htmlFor={fileId} className="mb-1 block text-xs text-quiet uppercase">
            {t('csv.import.file')}
          </label>
          <input
            id={fileId}
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/plain"
            disabled={importSheet.isPending}
            onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
            className="block min-h-11 w-full rounded-lg border border-control-line bg-surface p-2"
          />
        </div>
        {reading && <p role="status">{t('csv.import.reading')}</p>}
        {file && preview && (
          <>
            <Input
              label={t('csv.import.name')}
              value={name}
              maxLength={SHEET_NAME_MAX_LENGTH}
              onChange={(event) => setName(event.target.value)}
              error={nameIsValid ? undefined : t('csv.import.nameRequired')}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select
                label={t('csv.import.encoding')}
                value={choice.encoding ?? preview.encoding ?? ''}
                options={CSV_ENCODINGS.map((value) => ({ value, label: ENCODING_NAMES[value] }))}
                onChange={(value) => change({ encoding: csvEncodingSchema.parse(value) })}
              />
              <Select
                label={t('csv.import.delimiter')}
                value={choice.delimiter ?? preview.delimiter ?? ''}
                options={CSV_DELIMITERS.map((value) => ({
                  value,
                  label: t(`csv.import.delimiters.${value}`),
                }))}
                onChange={(value) => change({ delimiter: csvDelimiterSchema.parse(value) })}
              />
            </div>
          </>
        )}
        {preview?.ok === false && !reading && (
          <p role="alert" className="text-error">
            {t(`errors.${preview.problem.code}`, preview.problem)}
          </p>
        )}
        {preview?.ok && (
          <>
            <p className="text-sm">
              {t('csv.import.size', { rows: preview.rowCount, columns: preview.columnCount })}
            </p>
            {preview.madeTextCount > 0 && (
              <p className="text-sm">
                {t('csv.import.madeText', { count: preview.madeTextCount })}
              </p>
            )}
            {preview.rows.length === 0 ? (
              <p>{t('csv.import.empty')}</p>
            ) : (
              <PreviewTable summary={preview} locale={locale} />
            )}
          </>
        )}
        {importSheet.error && (
          <p role="alert" className="text-error">
            {t(`errors.${errorCodeOf(importSheet.error)}`, errorParamsOf(importSheet.error))}
          </p>
        )}
        <div>
          <Button type="submit" variant="primary" disabled={!ready} loading={importSheet.isPending}>
            {t('csv.import.submit')}
          </Button>
        </div>
      </form>
    </main>
  );
}
