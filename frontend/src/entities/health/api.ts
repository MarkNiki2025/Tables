import { healthResponseSchema, type HealthResponse } from '@gridly/shared/contracts';

export async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetch('/api/health');
  return healthResponseSchema.parse(await response.json());
}
