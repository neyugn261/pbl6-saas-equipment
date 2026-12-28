// A foreground demo process. Docker volumes and existing containers survive exit.
const { spawn, execFile } = require("node:child_process");
const { createInterface } = require("node:readline");
const { stripVTControlCharacters } = require("node:util");
const { buildPlan, cachedBuild } = require("./public-build.cjs");
const { createRequire } = require("node:module");
const execute = require("node:util").promisify(execFile);
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { names, root, req, targets, pause } = require("./runtime.cjs");
const qr = createRequire(path.join(root, "apps/web/package.json"))("qrcode");
const { domainOrigin } = require("./domain.cjs");
const { mailSettings, checkMail } = require("./mail.cjs");
const local = "http://127.0.0.1:8088";
const directory = path.join(root, ".local/quick-tunnel");
const children = new Set();
let stopping = false;

const logFile = path.join(
  directory,
  "logs",
  new Date().toISOString().replaceAll(":", "-") + "-" + process.pid + ".log",
);
let log;
let tunnelSecret;
let mailSecrets = [];
function redact(line) {
  if (tunnelSecret) line = line.replaceAll(tunnelSecret, "***");
  for (const secret of mailSecrets) line = line.replaceAll(secret, "***");
  return stripVTControlCharacters(line)
    .replace(/((?:TUNNEL_TOKEN|--token)[= ]+)[^\s"]+/gi, "$1***")
    .replace(/(\b(?:postgres(?:ql)?|amqps?|rediss?):\/\/)[^\s@]+@/gi, "$1***@")
    .replace(/(Bearer\s+)[^\s"]+/gi, "$1***")
    .replace(/([?&](?:x-amz-[^=]+|token|signature)=)[^&\s"]+/gi, "$1***")
    .replace(
      /("(?:password|accessToken|refreshToken|secret)"\s*:\s*")[^"]*/gi,
      "$1***",
    );
}
function record(label, line) {
  if (log)
    log.write(
      new Date().toISOString() + " [" + label + "] " + redact(line) + "\n",
    );
}
function progress(message, done = false) {
  record("demo", message);
  if (process.stdout.isTTY)
    process.stdout.write(
      "\r\x1b[2K" + (done ? "  ✓ " : "  … ") + message + (done ? "\n" : ""),
    );
  else if (done) console.log("  ✓ " + message);
}
function options(args) {
  const domain = args.includes("--domain");
  const external = args.includes("--external-tunnel");
  const allowed = [
    "--domain",
    "--external-tunnel",
    "--local",
    "--skip-build",
    "--force-build",
    "--protocol=auto",
    "--protocol=http2",
  ];
  if (
    (domain && args.includes("--local")) ||
    (external && !domain) ||
    args.some((x) => !allowed.includes(x)) ||
    args.filter((x) => x.startsWith("--protocol=")).length > 1 ||
    (args.includes("--skip-build") && args.includes("--force-build"))
  )
    throw Error(
      "pnpm demo:public [--local] hoặc pnpm demo:domain [--external-tunnel] [--skip-build | --force-build] [--protocol=http2|auto]",
    );
  return {
    domain,
    external,
    offline: args.includes("--local"),
    protocol: args.includes("--protocol=auto") ? "auto" : "http2",
    mode: args.includes("--skip-build")
      ? "skip"
      : args.includes("--force-build")
        ? "force"
        : "auto",
  };
}
function tunnelArgs(protocol) {
  return ["tunnel", "--protocol", protocol, "--url", local, "--no-autoupdate"];
}

function namedTunnel(protocol, token, env) {
  if (!token || /\s/.test(token))
    throw Error("Kiểm tra CLOUDFLARE_TUNNEL_TOKEN trong .env");
  return {
    args: ["tunnel", "--no-autoupdate", "--protocol", protocol, "run"],
    env: { PATH: env.PATH, HOME: env.HOME, TUNNEL_TOKEN: token },
  };
}

function tunnelOrigin(line) {
  // cloudflared can print documentation links before the actual tunnel.
  return line.match(
    /https:\/\/[a-z0-9]+(?:-[a-z0-9]+)*\.trycloudflare\.com(?=[\s|]|$)/,
  )?.[0];
}

function settings(origin, env) {
  return {
    ...env,
    LOG_LEVEL: env.LOG_LEVEL || "log",
    ASSET_QR_PORTAL_BASE_URL: origin + "/",
    CORS_ORIGINS: [origin, env.CORS_ORIGINS].filter(Boolean).join(","),
    MINIO_PUBLIC_ENDPOINT: origin,
  };
}

function port(value) {
  if (!/^\d+$/.test(value) || +value < 1 || +value > 65535)
    throw Error("Cổng dịch vụ không hợp lệ");
  return +value;
}

function nginxConfig(env) {
  const bucket = env.WORKORDER_ATTACHMENT_BUCKET;
  if (
    !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket ?? "") ||
    bucket.includes("..")
  )
    throw Error("Kiểm tra WORKORDER_ATTACHMENT_BUCKET trong .env");
  return fs
    .readFileSync(
      path.join(root, "infrastructure/nginx/quick-tunnel.conf"),
      "utf8",
    )
    .replaceAll("__GATEWAY__", port(env.API_GATEWAY_PORT || 3000))
    .replaceAll("__STORAGE__", port(env.MINIO_PORT || 9000))
    .replaceAll("__BUCKET__", bucket);
}

function stop(code, message) {
  if (stopping) return;
  stopping = true;
  if (message) {
    record("error", message);
    console.error(
      "\n  ✗ " + redact(message) + "\n  Log: " + path.relative(root, logFile),
    );
  } else console.log("\n  Đã dừng demo. Docker vẫn chạy.");
  record("demo", "Stopping child processes");
  const signal = (child, sig) => {
    try {
      process.kill(-child.pid, sig);
    } catch {
      /* already stopped */
    }
  };
  for (const child of children) signal(child, "SIGTERM");
  setTimeout(() => {
    for (const child of children) signal(child, "SIGKILL");
    process.exit(code);
  }, 3000).unref();
  process.exitCode = code;
}

function launch(
  bin,
  args,
  { cwd = root, env = process.env, background = false, onLine } = {},
) {
  if (stopping) throw Error("Đã dừng");
  const label = bin === process.execPath ? path.basename(cwd) : bin;
  record(label, args.join(" "));
  const child = spawn(bin, args, {
    cwd,
    env,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.add(child);
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream, crlfDelay: Infinity }).on(
      "line",
      (line) => {
        record(label, line);
        onLine?.(line);
      },
    );
  }
  const done = new Promise((resolve, reject) => {
    child.once("error", (e) => {
      children.delete(child);
      reject(e);
    });
    child.once("exit", (code) => {
      children.delete(child);
      if (!stopping && (background || code !== 0))
        reject(
          Error(bin + " dừng, mã " + code + " (" + path.basename(cwd) + ")"),
        );
      else resolve();
    });
  });
  if (!background) return done;
  done.catch((e) => stop(1, e.message));
  return child;
}

async function until(label, check, seconds = 90) {
  const end = Date.now() + seconds * 1000;
  while (!stopping && Date.now() < end) {
    if (await check()) return;
    await pause(750);
  }
  throw Error("Chưa sẵn sàng: " + label);
}

async function tunnel(protocol) {
  let origin;
  launch("cloudflared", tunnelArgs(protocol), {
    background: true,
    onLine(line) {
      origin ||= tunnelOrigin(stripVTControlCharacters(line));
    },
  });
  await until("Cloudflare Quick Tunnel", () => origin, 60);
  return origin;
}

async function checkDatabases(urls) {
  const { Client } = req("identity")("pg");
  for (const name of names) {
    const db = new Client({
      connectionString: urls[name],
      connectionTimeoutMillis: 3000,
    });
    try {
      await db.connect();
      const result = await db.query(
        "select migration_name from _prisma_migrations where finished_at is not null and rolled_back_at is null",
      );
      const applied = new Set(result.rows.map((row) => row.migration_name));
      const migrations = fs.readdirSync(
        path.join(root, "apps", name + "-service/prisma/migrations"),
        { withFileTypes: true },
      );
      if (
        migrations.some(
          (entry) => entry.isDirectory() && !applied.has(entry.name),
        )
      )
        throw Error("Thiếu migration");
    } catch (error) {
      throw Error(
        name +
          ": kiểm tra database và chạy pnpm db:migrate nếu cần (" +
          (error.code || "thiếu migration") +
          ")",
      );
    } finally {
      await db.end();
    }
  }
}

async function healthy(origin) {
  try {
    const response = await fetch(origin + "/health", {
      signal: AbortSignal.timeout(4000),
      redirect: "error",
    });
    if (!response.ok) return false;
    if (origin === local || origin.startsWith("https://")) {
      const data = await response.json();
      return (
        data.status === "ok" &&
        data.services?.identity === "up" &&
        data.services?.["service-request"] === "up"
      );
    }
    return true;
  } catch {
    return false;
  }
}

async function main(args) {
  fs.mkdirSync(path.dirname(logFile), { recursive: true, mode: 0o700 });
  log = fs.createWriteStream(logFile, { flags: "wx", mode: 0o600 });
  log.once("error", (e) => stop(1, "Không ghi được log (" + e.code + ")"));
  const { offline, protocol, mode, domain, external } = options(args);
  console.log(
    "\n  SERVIO — " +
      (offline ? "LOCAL" : domain ? "DOMAIN" : "PUBLIC") +
      " DEMO\n  ─────────────────────────────────────",
  );
  progress("Kiểm tra cấu hình");
  const { error } = req("identity")("dotenv").config({
    path: path.join(root, ".env"),
    quiet: true,
  });
  if (error) throw Error("Cần cấu hình .env trong thư mục gốc");
  const env = process.env;
  const mailEnv = {};
  for (const name of Object.keys(env)) {
    if (/^(DEMO_GMAIL_|SMTP_|IDENTITY_ACTIVATION_)/.test(name)) {
      mailEnv[name] = env[name];
      delete env[name];
    }
  }
  tunnelSecret = env.CLOUDFLARE_TUNNEL_TOKEN;
  delete env.CLOUDFLARE_TUNNEL_TOKEN;
  delete env.TUNNEL_TOKEN;
  const fixed = domain ? domainOrigin(env.DEMO_PUBLIC_URL) : null;
  const connector =
    domain && !external ? namedTunnel(protocol, tunnelSecret, env) : null;
  const urls = targets(env);
  const config = nginxConfig(env);
  const apps = ["api-gateway", ...names.map((name) => name + "-service")];
  const ports = apps.map((name) =>
    port(env[name.toUpperCase().replaceAll("-", "_") + "_PORT"]),
  );
  for (const number of [8088, ...ports]) {
    await new Promise((resolve, reject) => {
      const socket = net.createServer();
      socket.once("error", () =>
        reject(
          Error(
            "Cổng " +
              number +
              " đang bận. Hãy dừng phiên backend hoặc proxy cũ.",
          ),
        ),
      );
      socket.listen(number, "127.0.0.1", () => socket.close(resolve));
    });
  }
  if (!offline && !external) {
    await launch("cloudflared", ["--version"]);
  }
  progress("Docker");
  const file = path.join(directory, "nginx.conf");
  fs.writeFileSync(file, config);
  const nginx = ["-p", root + "/", "-c", file, "-e", "stderr"];
  await launch("nginx", [...nginx, "-t"]);
  await launch("docker", ["compose", "up", "-d", "--no-recreate"]);
  await until(
    "PostgreSQL",
    async () => {
      const db = new (req("identity")("pg").Client)({
        connectionString: urls.identity,
        connectionTimeoutMillis: 1500,
      });
      try {
        await db.connect();
        return true;
      } catch {
        return false;
      } finally {
        await db.end();
      }
    },
    30,
  );

  await until(
    "RabbitMQ, Redis và MinIO",
    async () => {
      try {
        const [, redis, storage] = await Promise.all([
          execute(
            "docker",
            [
              "compose",
              "exec",
              "-T",
              "rabbitmq",
              "rabbitmq-diagnostics",
              "-q",
              "ping",
            ],
            { timeout: 8000 },
          ),
          execute(
            "docker",
            ["compose", "exec", "-T", "redis", "redis-cli", "ping"],
            { timeout: 4000 },
          ),
          fetch(
            "http://127.0.0.1:" +
              port(env.MINIO_PORT || 9000) +
              "/minio/health/live",
            { signal: AbortSignal.timeout(4000), redirect: "error" },
          ),
        ]);
        return redis.stdout.trim() === "PONG" && storage.ok;
      } catch (e) {
        record("docker", e.message);
        return false;
      }
    },
    45,
  );
  progress("Docker", true);
  progress("Migration");
  await checkDatabases(urls);
  progress("Migration                 8/8", true);
  for (const web of [false, true]) {
    const label = web ? "Frontend" : "Backend";
    progress("Kiểm tra và build " + label);
    const status = await cachedBuild(
      root,
      path.join(directory, web ? "web.json" : "backend.json"),
      buildPlan(root, apps, web, env),
      mode,
      () => launch("pnpm", web ? ["--filter", "web", "build"] : ["demo:build"]),
    );
    progress(label + " · " + status, true);
  }
  progress("Nginx");
  launch("nginx", [...nginx, "-g", "daemon off;"], { background: true });
  await until(
    "Nginx",
    async () => {
      try {
        return (await fetch(local)).ok;
      } catch {
        return false;
      }
    },
    10,
  );
  progress("Nginx", true);
  if (!offline && !domain) progress("Cloudflare Quick Tunnel");
  const origin = offline ? local : (fixed ?? (await tunnel(protocol)));
  if (!offline && !domain)
    progress(
      "Cloudflare Tunnel · " + (protocol === "http2" ? "HTTP/2" : "auto"),
      true,
    );
  progress("Kiểm tra các dịch vụ");

  const runtime = settings(origin, env);
  const mail = mailSettings(mailEnv, origin);
  mailSecrets = [
    mail?.SMTP_PASSWORD,
    mail?.IDENTITY_ACTIVATION_ENCRYPTION_KEY,
  ].filter(Boolean);
  progress("Kiểm tra SMTP");
  try {
    progress("SMTP · " + (await checkMail(mail)), true);
  } catch (error) {
    const warning = "SMTP · " + error.message;
    record("smtp", warning);
    console.warn("\n  ⚠ " + warning);
  }
  for (const name of apps)
    launch(process.execPath, ["dist/main.js"], {
      cwd: path.join(root, "apps", name),
      env:
        name === "identity-service" && mail ? { ...runtime, ...mail } : runtime,
      background: true,
    });
  await Promise.all(
    ports.map((number, i) =>
      until(apps[i], () => healthy("http://127.0.0.1:" + number)),
    ),
  );
  await until("Gateway qua Nginx", () => healthy(local));
  if (connector) {
    launch("cloudflared", connector.args, {
      background: true,
      env: connector.env,
    });
  }
  if (!offline) {
    await until(
      "HTTPS công khai tại " + origin + " · kiểm tra route HTTP tới " + local,
      () => healthy(origin),
    );
    if (domain)
      progress(
        external
          ? "HTTPS · dùng tunnel có sẵn"
          : "HTTPS · Named Tunnel · " +
              (protocol === "http2" ? "HTTP/2" : "auto"),
        true,
      );
  }
  progress("Dịch vụ                   9/9", true);
  console.log("\n  ● SERVER ONLINE\n  " + origin + "\n");
  if (!offline) {
    console.log(await qr.toString(origin, { type: "terminal", small: true }));
    const image = path.join(directory, "server.png");
    await qr.toFile(image, origin, { width: 480, margin: 4 });
    record("demo", image);
  }
  console.log("  Ctrl+C để kết thúc phiên demo.");
}

if (require.main === module) {
  for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"])
    process.on(sig, () => stop(0));
  main(process.argv.slice(2)).catch((e) => {
    record("error", e.stack);
    stop(1, e.message);
  });
}
module.exports = {
  namedTunnel,
  tunnelOrigin,
  settings,
  nginxConfig,
  options,
  tunnelArgs,
  redact,
};
