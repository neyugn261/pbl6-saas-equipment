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
