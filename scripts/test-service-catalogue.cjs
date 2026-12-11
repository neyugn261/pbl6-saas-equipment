// Runs on Windows and Linux. Never resets a development database.
const assert = require("node:assert/strict");
const path = require("node:path");
const { createRequire } = require("node:module");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const assetRequire = createRequire(
  path.join(root, "apps/asset-service/package.json"),
);
assetRequire("dotenv").config({ path: path.join(root, ".env"), quiet: true });

async function main() {
  assert.ok(
    !["production", "staging"].includes(process.env.NODE_ENV),
    "Tests refuse production/staging",
  );
  const env = { ...process.env, NODE_ENV: "test" };
  for (const service of ["ASSET", "MAINTENANCE"]) {
    const raw =
      env[`${service}_TEST_DATABASE_URL`] || env[`${service}_DATABASE_URL`];
    assert.ok(raw, `${service}_TEST_DATABASE_URL is required`);
    const url = new URL(raw);
    assert.ok(
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname),
      "Integration test requires PostgreSQL on localhost (publish the Docker port when needed)",
    );
    const database = `${service.toLowerCase()}_test_db`;
    if (!env[`${service}_TEST_DATABASE_URL`]) url.pathname = "/" + database;
    assert.equal(url.pathname, "/" + database, `Only ${database} is allowed`);
    env[`${service}_TEST_DATABASE_URL`] = url.href;
  }
  const cwd = path.join(root, "apps", "asset-service");
  const guard = path.join(cwd, "test/support/local-network-only.cjs");
  env.NODE_OPTIONS =
    `--require ${JSON.stringify(guard)} ${env.NODE_OPTIONS ?? ""}`.trim();
  const result = spawnSync(
    process.execPath,
    [
      "--experimental-vm-modules",
      "--disable-warning=ExperimentalWarning",
      "node_modules/jest/bin/jest.js",
      "--config",
      "test/jest-db.json",
      "--runInBand",
      "--runTestsByPath",
      "test/service-catalogue.integration.ts",
    ],
    { cwd, env, stdio: "inherit" },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
