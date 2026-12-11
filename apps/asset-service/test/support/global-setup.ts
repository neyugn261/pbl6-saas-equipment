import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { requireTestDatabaseUrl } from '@pbl6/testing';

/** Apply Asset migrations to the dedicated test DB before integration tests. */
export default function globalSetup(): void {
  loadEnv({ path: '../../.env', quiet: true });
  const testUrl = requireTestDatabaseUrl('ASSET_TEST_DATABASE_URL');
  execFileSync(process.execPath, [resolve('node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
    stdio: 'inherit',
    env: { ...process.env, ASSET_DATABASE_URL: testUrl },
  });
}
