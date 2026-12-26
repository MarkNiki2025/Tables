import { queryOptions, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { fetchVersion, fetchVersions } from '@entities/sheet/api';

const versionsKey = (sheetId: string) => ['sheets', sheetId, 'versions'];

export function versionOptions(sheetId: string, version: number) {
  return queryOptions({
    queryKey: ['version', sheetId, version],
    queryFn: () => fetchVersion(sheetId, version),
    staleTime: Infinity,
    retry: false,
  });
}

export function useVersions(sheetId: string) {
  return useInfiniteQuery({
    queryKey: versionsKey(sheetId),
    queryFn: ({ pageParam }) => fetchVersions(sheetId, pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: ({ versions, hasMore }) => (hasMore ? versions.at(-1)?.version : undefined),
    staleTime: 0,
    retry: false,
  });
}

export function useVersion(sheetId: string, version: number) {
  return useQuery(versionOptions(sheetId, version));
}

export function useRefreshVersions(sheetId: string): () => void {
  const queryClient = useQueryClient();
  return useCallback(
    () => void queryClient.invalidateQueries({ queryKey: versionsKey(sheetId) }),
    [queryClient, sheetId],
  );
}
