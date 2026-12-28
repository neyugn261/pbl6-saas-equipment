const fs = require("node:fs");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const { root, req } = require("./runtime.cjs");

function keyFor(directory) {
  const file = path.join(directory, "activation.key");
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  try {
    fs.writeFileSync(file, randomBytes(32).toString("hex"), {
      flag: "wx",
      mode: 0o600,
    });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
  }
  return fs.readFileSync(file, "utf8").trim();
}

function mailSettings(env, origin, directory = path.join(root, ".local/mail")) {
  const user = env.DEMO_GMAIL_USER?.trim();
  const password = env.DEMO_GMAIL_APP_PASSWORD?.replace(/\s/g, "");
  if (!user && !password && !env.SMTP_HOST) return null;
  if (user || password) {
    if (
      !/^[a-z0-9._+-]+@gmail\.com$/i.test(user ?? "") ||
      !/^[a-z0-9]{16}$/i.test(password ?? "")
    )
      throw Error(
        "Kiểm tra DEMO_GMAIL_USER và mật khẩu ứng dụng Gmail 16 ký tự trong .env",
      );
    if (env.SMTP_HOST)
      throw Error("Chỉ chọn một cấu hình DEMO_GMAIL hoặc SMTP_HOST");
  }
  const key = env.IDENTITY_ACTIVATION_ENCRYPTION_KEY || keyFor(directory);
  if (!/^[a-f0-9]{64}$/i.test(key))
    throw Error(
      "Khóa mã hóa thư không hợp lệ. Kiểm tra .env và .local/mail/activation.key",
    );
  const smtp = user
    ? {
        SMTP_HOST: "smtp.gmail.com",
        SMTP_PORT: "465",
        SMTP_SECURE: "true",
        SMTP_USER: user,
        SMTP_PASSWORD: password,
        SMTP_FROM: "Servio <" + user + ">",
      }
    : Object.fromEntries(
        Object.entries(env).filter(([name]) => name.startsWith("SMTP_")),
      );
  if (!smtp.SMTP_FROM || !!smtp.SMTP_USER !== !!smtp.SMTP_PASSWORD)
    throw Error("Kiểm tra SMTP_FROM và cặp SMTP_USER, SMTP_PASSWORD");
  return {
    ...smtp,
    IDENTITY_ACTIVATION_ENCRYPTION_KEY: key,
    IDENTITY_ACTIVATION_URL_BASE: origin + "/activate#token=",
    IDENTITY_EXPOSE_ACTIVATION_TOKEN: "false",
  };
}

async function checkMail(mail, send = false) {
  if (!mail) return "Chưa cấu hình";
  const transport = req("identity")("nodemailer").createTransport({
    host: mail.SMTP_HOST,
    port: Number(mail.SMTP_PORT || 1025),
    secure: mail.SMTP_SECURE === "true",
    requireTLS: mail.SMTP_REQUIRE_TLS === "true",
    ...(mail.SMTP_USER
      ? { auth: { user: mail.SMTP_USER, pass: mail.SMTP_PASSWORD } }
      : {}),
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });
  try {
    await transport.verify();
    if (!send) return "Đã kết nối";
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(mail.SMTP_USER || ""))
      throw Error("Cần địa chỉ email người gửi hợp lệ để gửi thử");
    await transport.sendMail({
      from: mail.SMTP_FROM,
      to: mail.SMTP_USER,
      subject: "Servio · Kiểm tra gửi thư",
      text: "Servio đã kết nối SMTP. Đây là thư kiểm tra từ máy chủ của bạn.",
    });
    return "SMTP đã nhận thư thử. Kiểm tra hộp thư người gửi.";
  } catch (e) {
    if (e.code === "EAUTH")
      throw Error(
        "Xác thực SMTP thất bại. Kiểm tra tài khoản và mật khẩu ứng dụng.",
      );
    if (send && !mail.SMTP_USER)
      throw Error("Cần địa chỉ email trong SMTP_USER để gửi thử");
    throw Error(
      "Không thể " +
        (send ? "gửi thư thử" : "kết nối SMTP") +
        ". Kiểm tra mạng, máy chủ, cổng và TLS.",
    );
  } finally {
    transport.close();
  }
}
async function main(args) {
  if (args.length && (args.length !== 1 || args[0] !== "--send"))
    throw Error("pnpm mail:test [--send]");
  req("identity")("dotenv").config({
    path: path.join(root, ".env"),
    quiet: true,
  });
  const mail = mailSettings(
    process.env,
    process.env.DEMO_PUBLIC_URL || "http://localhost:5173",
  );
  if (!mail)
    throw Error(
      "Chưa cấu hình Gmail. Điền DEMO_GMAIL_USER và DEMO_GMAIL_APP_PASSWORD trong .env",
    );
  console.log(await checkMail(mail, args.includes("--send")));
}
if (require.main === module)
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
module.exports = { mailSettings, checkMail };
