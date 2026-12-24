import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from './api';

const REFRESH_INTERVAL_MS = 5000;

export function useHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    refetchInterval: REFRESH_INTERVAL_MS,
    // The interval already repeats the request; retries would only delay the bad news.
    retry: false,
  });
}
