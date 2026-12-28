const test = require("node:test");
const assert = require("node:assert/strict");
const { tunnelOrigin, settings, nginxConfig } = require("./public.cjs");
const url = "https://servio-test-ready.trycloudflare.com";

test("extract the generated HTTPS origin only", () => {
  assert.equal(tunnelOrigin("INF |  " + url + "    |"), url);
  for (const line of [
    "https://developers.cloudflare.com",
    url + ".example.org",
    url + "@example.org",
    url + "/anything",
    "http://bad.trycloudflare.com",
  ])
    assert.equal(tunnelOrigin(line), undefined);
});

test("pass the same public origin to gateway, equipment QR and signed URLs without editing the input", () => {
  const env = {
    CORS_ORIGINS: "http://localhost:5173",
    MINIO_PUBLIC_ENDPOINT: "http://localhost:9000",
  };
  const result = settings(url, env);
  assert.equal(result.CORS_ORIGINS, url + ",http://localhost:5173");
  assert.equal(result.MINIO_PUBLIC_ENDPOINT, url);
  assert.equal(result.ASSET_QR_PORTAL_BASE_URL, url + "/");
  assert.equal(env.MINIO_PUBLIC_ENDPOINT, "http://localhost:9000");
});

test("proxy web, app and signed objects only through the local listener", () => {
  const config = nginxConfig({
    WORKORDER_ATTACHMENT_BUCKET: "bk-demo",
    API_GATEWAY_PORT: 3030,
    MINIO_PORT: 9090,
  });
  for (const value of [
    "listen 127.0.0.1:8088",
    "location = /health",
    "location /assets/ { try_files $uri =404; }",
    "location = /index.html { expires -1; }",
    '404 "no-store";',
    "add_header Cache-Control $asset_error_cache always;",
    "/gateway/api/",
    "location /api/",
    "127.0.0.1:3030/api/",
    "/bk-demo/workorder-attachments/",
    "127.0.0.1:9090",
    "X-Amz-Signature",
  ])
    assert.ok(config.includes(value), value);
  assert.throws(() =>
    nginxConfig({ WORKORDER_ATTACHMENT_BUCKET: "x; include bad" }),
  );
  assert.throws(() =>
    nginxConfig({ WORKORDER_ATTACHMENT_BUCKET: "bk-demo", MINIO_PORT: "abc" }),
  );
});

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { options, tunnelArgs, redact } = require("./public.cjs");
const { buildPlan, cachedBuild } = require("./public-build.cjs");

test("HTTP/2 is the default edge transport, auto is opt-in", () => {
  assert.deepEqual(tunnelArgs(options([]).protocol).slice(0, 3), [
    "tunnel",
    "--protocol",
    "http2",
  ]);
  assert.equal(options(["--protocol=auto"]).protocol, "auto");
  assert.throws(() => options(["--skip-build", "--force-build"]));
  assert.throws(() => options(["--protocol=unknown"]));
});

test("remove ANSI, auth headers, credentials and signed parameters from logs", () => {
  const output = redact(
    '\x1b[31mBearer sensitive\x1b[0m postgresql://user:sensitive@local/db ?X-Amz-Signature=sensitive&token=sensitive {"refreshToken":"sensitive"}',
  );
  assert.doesNotMatch(output, /sensitive|\x1b/);
  assert.match(output, /local\/db/);
});

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "servio-cache-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (name, content = "data") => {
    const dest = path.join(root, name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content);
  };
  write("packages/auth/package.json");
  write("apps/web/src/App.tsx");
  write("apps/api-gateway/src/main.ts");
  const runs = { web: 0, backend: 0 };
  async function run(name, mode = "auto", env = {}, failure = false) {
    const plan = buildPlan(root, ["api-gateway"], name === "web", env);
    return cachedBuild(
      root,
      path.join(root, name + ".json"),
      plan,
      mode,
      async () => {
        runs[name]++;
        if (failure) throw Error("interrupted");
        for (const file of plan.required) write(file);
        if (name === "web") write("apps/web/dist/assets/main.js");
      },
    );
  }
  return { write, run, runs };
}

test("separate content-based caches cover untracked input, generated code, env and output changes", async (t) => {
  const { write, run, runs } = fixture(t);
  const both = async () => {
    await run("backend");
    await run("web");
  };
  await both();
  write("apps/api-gateway/src/generated/prisma/client.ts");
  write("apps/web/src/App.tsx");
  write("README.md");
  await both();
  assert.deepEqual(runs, { web: 1, backend: 1 });
  write("apps/web/src/new.ts");
  await both();
  assert.deepEqual(runs, { web: 2, backend: 1 });
  write("packages/auth/src/index.ts");
  await both();
  assert.deepEqual(runs, { web: 2, backend: 2 });
  write("apps/web/dist/assets/main.js", "changed");
  await both();
  assert.equal(runs.web, 3);
  await run("web", "auto", { VITE_GATEWAY_API_URL: "/custom" });
  assert.equal(runs.web, 4);
  write("pnpm-lock.yaml");
  await both();
  assert.deepEqual(runs, { web: 5, backend: 3 });
});

test("missing artifacts, manual overrides and interrupted builds", async (t) => {
  const { run, runs } = fixture(t);
  await assert.rejects(run("web", "skip"), /Thiếu/);
  await run("web");
  await run("web", "skip");
  assert.equal(runs.web, 1);
  await assert.rejects(run("web", "force", {}, true), /interrupted/);
  await run("web");
  assert.equal(runs.web, 3);
});

const { domainOrigin } = require("./domain.cjs");
const { namedTunnel } = require("./public.cjs");

test("fixed domain uses one HTTPS origin for signed URLs, CORS and equipment QR", () => {
  const origin = domainOrigin("https://Servio.example.org/");
  assert.equal(origin, "https://servio.example.org");
  const env = settings(origin, {});
  assert.equal(env.MINIO_PUBLIC_ENDPOINT, origin);
  assert.equal(env.ASSET_QR_PORTAL_BASE_URL, origin + "/");
  assert.equal(env.CORS_ORIGINS, origin);
  for (const invalid of [
    undefined,
    "http://example.org",
    origin + "/api",
    origin + "?a",
    origin + "#x",
    "https://user@example.org",
    origin + ":8088",
  ])
    assert.throws(() => domainOrigin(invalid), /DEMO_PUBLIC_URL/);
});

test("named tunnel accepts a managed or existing connector, separate from Quick Tunnel", () => {
  const managed = options(["--domain"]);
  assert.ok(managed.domain && !managed.external);
  assert.ok(options(["--domain", "--external-tunnel"]).external);
  assert.throws(() => options(["--domain", "--local"]));
  assert.throws(() => options(["--external-tunnel"]));
  assert.throws(() => namedTunnel("http2", "", {}));
  const command = namedTunnel(managed.protocol, "private-value", {
    DATABASE_URL: "secret",
  });
  assert.deepEqual(command.args, [
    "tunnel",
    "--no-autoupdate",
    "--protocol",
    "http2",
    "run",
  ]);
  assert.equal(command.env.TUNNEL_TOKEN, "private-value");
  assert.equal(command.env.DATABASE_URL, undefined);
  assert.doesNotMatch(
    redact("TUNNEL_TOKEN=private-value --token private-value"),
    /private-value/,
  );
});
