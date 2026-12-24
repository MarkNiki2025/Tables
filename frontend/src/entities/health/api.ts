import { healthResponseSchema, type HealthResponse } from '@gridly/shared/contracts';
import { publicRequest } from '../http';

export function fetchHealth(): Promise<HealthResponse> {
  return publicRequest('/health', healthResponseSchema, { acceptedStatuses: [503] });
}
