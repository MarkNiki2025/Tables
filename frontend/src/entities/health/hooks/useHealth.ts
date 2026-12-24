import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from '@entities/health/api';

const REFRESH_INTERVAL_MS = 5000;

export function useHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    refetchInterval: REFRESH_INTERVAL_MS,
    retry: false,
  });
}
