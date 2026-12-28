const { spawnSync } = require("node:child_process");
const { root, req } = require("./runtime.cjs");
const path = require("node:path");

function domainOrigin(value) {
  if (
    !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\/?$/i.test(
      value ?? "",
    )
  )
    throw Error("DEMO_PUBLIC_URL phải là tên miền HTTPS, không kèm đường dẫn");
  return new URL(value).origin;
}

if (require.main === module) {
  try {
    const { parsed } = req("identity")("dotenv").config({
      path: path.join(root, ".env"),
      quiet: true,
      processEnv: {},
    });
    const origin = domainOrigin(
      process.env.DEMO_PUBLIC_URL ?? parsed?.DEMO_PUBLIC_URL,
    );
    const result = spawnSync(
      "flutter",
      ["build", "apk", "--release", "--dart-define=API_BASE_URL=" + origin],
      {
        cwd: path.join(root, "apps/mobile"),
        stdio: "inherit",
      },
    );
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { domainOrigin };
