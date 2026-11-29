// Run the H3 DB suite with exactly the owning test DBs; never use dev URLs.
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
require('../apps/asset-service/node_modules/dotenv').config({ path: path.join(root, '.env'), quiet: true });
const { requireTestDatabaseUrl } = require('../packages/testing/dist');
const asset = requireTestDatabaseUrl('ASSET_TEST_DATABASE_URL');
const maintenance = new URL(asset); maintenance.pathname = '/maintenance_test_db';
process.env.MAINTENANCE_TEST_DATABASE_URL ??= maintenance.href;
requireTestDatabaseUrl('MAINTENANCE_TEST_DATABASE_URL');
const cwd = path.join(root, 'apps/asset-service');
execFileSync(process.execPath, ['--experimental-vm-modules', '--disable-warning=ExperimentalWarning', 'node_modules/jest/bin/jest.js', '--config', 'test/jest-db.json', '--runInBand', ...(process.argv.slice(2).length ? process.argv.slice(2) : ['minh-ux.integration'])], { cwd, env: process.env, stdio: 'inherit' });
