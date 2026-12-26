export interface Settings {
  databaseUrl: string;
  accessSecret: string;
  backendPort: number;
  frontendPort: number;
  serverLog: string;
}

const SETTINGS_VARIABLE = 'E2E_SETTINGS';

export function settingsToEnv(settings: Settings): Record<string, string> {
  return { [SETTINGS_VARIABLE]: JSON.stringify(settings) };
}

export function readSettings(): Settings {
  const settings = process.env[SETTINGS_VARIABLE];
  if (!settings) throw new Error('Start the browser tests with "npm run test:e2e".');
  return JSON.parse(settings) as Settings;
}
