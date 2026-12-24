import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createSheet, deleteSheet, fetchSheets, renameSheet } from '@entities/sheet/api';

const SHEETS_KEY = ['sheets'];

export function useSheets() {
  return useQuery({ queryKey: SHEETS_KEY, queryFn: fetchSheets, retry: false });
}

export function useCreateSheet() {
  return useSheetMutation(createSheet);
}

export function useRenameSheet() {
  return useSheetMutation(renameSheet);
}

export function useDeleteSheet() {
  return useSheetMutation(deleteSheet);
}

function useSheetMutation<Input, Result>(mutationFn: (input: Input) => Promise<Result>) {
  const queryClient = useQueryClient();
  const reloadSheets = () => queryClient.invalidateQueries({ queryKey: SHEETS_KEY });

  return useMutation({
    mutationFn: (input: Input) => mutationFn(input),
    onSuccess: reloadSheets,
    onError: () => void reloadSheets(),
  });
}
