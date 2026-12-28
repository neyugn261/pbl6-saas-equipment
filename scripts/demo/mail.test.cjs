const test = require("node:test");
const assert = require("node:assert/strict");
const net = require("node:net");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { createInterface } = require("node:readline");
const { mailSettings, checkMail } = require("./mail.cjs");

test("demo Gmail is optional, reuses the private key and follows the current origin", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "servio-mail-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const origin = "https://demo.example";
  assert.equal(await checkMail(mailSettings({}, origin, dir)), "Chưa cấu hình");
  const env = { DEMO_GMAIL_USER: "example@gmail.com" };
  assert.throws(() => mailSettings(env, origin, dir), /16/);
  env.DEMO_GMAIL_APP_PASSWORD = "abcd efgh ijkl mnop";
  const first = mailSettings(env, origin, dir);
  assert.equal(first.SMTP_PASSWORD, "abcdefghijklmnop");
  assert.equal(first.SMTP_SECURE, "true");
  assert.equal(first.SMTP_PORT, "465");
  assert.equal(first.SMTP_FROM, "Servio <example@gmail.com>");
  assert.equal(first.IDENTITY_ACTIVATION_URL_BASE, origin + "/activate#token=");
  const next = mailSettings(env, "https://new.trycloudflare.com", dir);
  assert.equal(
    next.IDENTITY_ACTIVATION_URL_BASE,
    "https://new.trycloudflare.com/activate#token=",
  );
  assert.match(first.IDENTITY_ACTIVATION_ENCRYPTION_KEY, /^[a-f0-9]{64}$/);
  assert.equal(
    next.IDENTITY_ACTIVATION_ENCRYPTION_KEY,
    first.IDENTITY_ACTIVATION_ENCRYPTION_KEY,
  );
  if (process.platform !== "win32")
    assert.equal(fs.statSync(path.join(dir, "activation.key")).mode & 0o077, 0);
});

test("local SMTP verifies without sending and sends to self only on request", async (t) => {
  const recipients = [];
  let messages = 0;
  const server = net.createServer((socket) => {
    socket.write("220 localhost SMTP\r\n");
    let data = false;
    createInterface({ input: socket }).on("line", (line) => {
      if (data && line !== ".") return;
      if (data) {
        messages++;
        data = false;
      }
      if (line.startsWith("EHLO"))
        return socket.write("250-localhost\r\n250 AUTH PLAIN\r\n");
      if (line.startsWith("AUTH")) return socket.write("235 ok\r\n");
      if (line.startsWith("RCPT TO:")) recipients.push(line);
      if (line === "DATA") {
        data = true;
        return socket.write("354 ready\r\n");
      }
      if (line === "QUIT") return socket.end("221 bye\r\n");
      socket.write("250 ok\r\n");
    });
  });
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  t.after(() => server.close());
  const mail = mailSettings(
    {
      SMTP_HOST: "127.0.0.1",
      SMTP_FROM: "test@example.org",
      SMTP_PORT: String(server.address().port),
      SMTP_USER: "test@example.org",
      SMTP_PASSWORD: "test-only",
      IDENTITY_ACTIVATION_ENCRYPTION_KEY: "a".repeat(64),
    },
    "http://localhost:8088",
  );
  assert.equal(await checkMail(mail), "Đã kết nối");
  assert.equal(messages, 0);
  await checkMail(mail, true);
  assert.equal(messages, 1);
  assert.deepEqual(recipients, ["RCPT TO:<test@example.org>"]);
});
