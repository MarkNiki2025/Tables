import { healthResponseSchema, type HealthResponse } from '@gridly/shared/contracts';

export async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetch('/api/health');
  // 503 also carries a valid body: the server is up and reports that the database is down.
  return healthResponseSchema.parse(await response.json());
}
