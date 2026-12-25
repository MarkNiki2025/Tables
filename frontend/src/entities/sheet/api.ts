import {
  missedOperationsSchema,
  operationResultSchema,
  sheetContentSchema,
  sheetListSchema,
  sheetSummarySchema,
  type CreateSheetRequest,
  type MissedOperations,
  type OperationRequest,
  type OperationResult,
  type RenameSheetRequest,
  type SheetContent,
  type SheetSummary,
} from '@gridly/shared/contracts';
import { noContentSchema, request } from '@entities/http';

export interface SheetRename extends RenameSheetRequest {
  id: string;
}

export function fetchSheets(): Promise<SheetSummary[]> {
  return request('/sheets', sheetListSchema);
}

export function createSheet(sheet: CreateSheetRequest): Promise<SheetSummary> {
  return request('/sheets', sheetSummarySchema, { method: 'POST', body: sheet });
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

export function sendOperation(id: string, operation: OperationRequest): Promise<OperationResult> {
  return request(`/sheets/${id}/operations`, operationResultSchema, {
    method: 'POST',
    body: operation,
  });
}

export function fetchMissedOperations(id: string, after: number): Promise<MissedOperations> {
  return request(`/sheets/${id}/operations?after=${after}`, missedOperationsSchema);
}
