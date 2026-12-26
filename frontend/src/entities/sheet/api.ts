import {
  missedOperationsSchema,
  operationResultSchema,
  sheetContentSchema,
  sheetListSchema,
  sheetSummarySchema,
  versionContentSchema,
  versionsPageSchema,
  SHARE_TOKEN_HEADER,
  type VersionContent,
  type VersionsPage,
  type CreateSheetRequest,
  type ImportQuery,
  type Locale,
  type MissedOperations,
  type SheetRequest,
  type OperationResult,
  type RenameSheetRequest,
  type SheetContent,
  type SheetSummary,
} from '@gridly/shared/contracts';
import { noContentSchema, publicRequest, request, requestFile } from '@entities/http';

export interface SheetRename extends RenameSheetRequest {
  id: string;
}

export function fetchSheets(): Promise<SheetSummary[]> {
  return request('/sheets', sheetListSchema);
}

export function createSheet(sheet: CreateSheetRequest): Promise<SheetSummary> {
  return request('/sheets', sheetSummarySchema, { method: 'POST', body: sheet });
}

export interface CsvImport {
  query: ImportQuery;
  file: Blob;
}

export function importSheet({ query, file }: CsvImport): Promise<SheetSummary> {
  const parameters = new URLSearchParams(query);
  return request(`/sheets/import?${parameters}`, sheetSummarySchema, {
    method: 'POST',
    file,
    statusErrors: { 413: { code: 'CSV_TOO_LARGE' } },
  });
}

export interface CsvExport {
  id: string;
  locale: Locale;
}

export function exportSheet({ id, locale }: CsvExport): Promise<Blob> {
  return requestFile(`/sheets/${id}/export?locale=${locale}`);
}

export function renameSheet({ id, ...changes }: SheetRename): Promise<SheetSummary> {
  return request(`/sheets/${id}`, sheetSummarySchema, { method: 'PATCH', body: changes });
}

export function deleteSheet(id: string): Promise<void> {
  return request(`/sheets/${id}`, noContentSchema, { method: 'DELETE' });
}

export function fetchSheet(id: string): Promise<SheetContent> {
  return request(`/sheets/${id}`, sheetContentSchema);
}

export function sendOperation(id: string, operation: SheetRequest): Promise<OperationResult> {
  return request(`/sheets/${id}/operations`, operationResultSchema, {
    method: 'POST',
    body: operation,
  });
}

export function fetchMissedOperations(id: string, after: number): Promise<MissedOperations> {
  return request(`/sheets/${id}/operations?after=${after}`, missedOperationsSchema);
}

export function fetchVersions(id: string, before?: number): Promise<VersionsPage> {
  const query = before === undefined ? '' : `?before=${before}`;
  return request(`/sheets/${id}/versions${query}`, versionsPageSchema);
}

export function fetchVersion(id: string, version: number): Promise<VersionContent> {
  return request(`/sheets/${id}/versions/${version}`, versionContentSchema);
}

export function fetchSharedSheet(token: string): Promise<SheetContent> {
  return publicRequest('/shared', sheetContentSchema, {
    headers: { [SHARE_TOKEN_HEADER]: token },
  });
}

export function fetchSharedMissedOperations(
  token: string,
  after: number,
): Promise<MissedOperations> {
  return publicRequest(`/shared/operations?after=${after}`, missedOperationsSchema, {
    headers: { [SHARE_TOKEN_HEADER]: token },
  });
}
