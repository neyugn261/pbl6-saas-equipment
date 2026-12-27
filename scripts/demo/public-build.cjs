const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

function fingerprint(root, entries, extra = {}) {
  const hash = createHash("sha256").update(JSON.stringify(extra));
  function visit(relative) {
    const absolute = path.join(root, relative);
    const stat = fs.statSync(absolute, { throwIfNoEntry: false });
    if (!stat) return;
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(absolute).sort()) {
        if (name === "generated" && relative.endsWith("/src")) continue;
        visit(path.join(relative, name));
      }
    } else if (stat.isFile()) {
      hash
        .update(JSON.stringify([relative, stat.size]))
        .update(fs.readFileSync(absolute));
    }
  }
  entries.forEach(visit);
  return hash.digest("hex");
}

function buildPlan(root, apps, web, env) {
  const packages = fs
    .readdirSync(path.join(root, "packages"))
    .filter((name) =>
      fs.existsSync(path.join(root, "packages", name, "package.json")),
    );
  const projects = web
    ? ["apps/web"]
    : [
        ...packages.map((name) => "packages/" + name),
        ...apps.map((name) => "apps/" + name),
      ];
  const inputs = [
    "package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "patches",
  ];
  if (!web) inputs.push("packages/tsconfig.base.json");
  for (const project of projects) {
    inputs.push(project + "/src");
    for (const file of fs.readdirSync(path.join(root, project)).sort()) {
      if (
        /^(package\.json|tsconfig.*\.json|nest-cli\.json|prisma\.config\.ts|vite\.config\.ts)$/.test(
          file,
        )
      )
        inputs.push(project + "/" + file);
    }
    if (web) {
      inputs.push("apps/web/index.html", "apps/web/public");
      for (const file of [
        ".env",
        ".env.local",
        ".env.production",
        ".env.production.local",
      ])
        inputs.push("apps/web/" + file);
    } else inputs.push(project + "/prisma/schema.prisma");
  }
  const extra = {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    mode: env.NODE_ENV,
  };
  if (web)
    extra.vite = Object.keys(env)
      .filter((k) => k.startsWith("VITE_"))
      .sort()
      .map((k) => [k, env[k]]);
  return {
    inputs,
    extra,
    outputs: projects.map((project) => project + "/dist"),
    required: projects.map(
      (project) =>
        project +
        "/dist/" +
        (web
          ? "index.html"
          : project.startsWith("packages/")
            ? "index.js"
            : "main.js"),
    ),
  };
}

// Never trust a previous stamp after a failed/interrupted build or external edits to dist.
async function cachedBuild(root, file, plan, mode, build) {
  const { inputs, extra, outputs, required } = plan;
  const missing = () =>
    required.find((entry) => !fs.existsSync(path.join(root, entry)));
  if (mode === "skip") {
    if (missing())
      throw Error("Thiếu " + missing() + ". Chạy lại không kèm --skip-build.");
    return "bỏ qua theo yêu cầu";
  }
  const before = fingerprint(root, inputs, extra);
  if (mode !== "force" && !missing()) {
    let previous;
    try {
      previous = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT" && !(error instanceof SyntaxError))
        throw error;
    }
    if (
      previous?.inputs === before &&
      previous.outputs === fingerprint(root, outputs)
    )
      return "không đổi, bỏ qua build";
  }
  fs.rmSync(file, { force: true });
  await build();
  if (missing()) throw Error("Build thiếu " + missing());
  if (before !== fingerprint(root, inputs, extra))
    throw Error("Mã nguồn đã thay đổi trong khi build. Vui lòng chạy lại.");
  const temp = file + "." + process.pid + ".tmp";
  fs.writeFileSync(
    temp,
    JSON.stringify({ inputs: before, outputs: fingerprint(root, outputs) }),
  );
  fs.renameSync(temp, file);
  return "đã build";
}

module.exports = { buildPlan, cachedBuild };
