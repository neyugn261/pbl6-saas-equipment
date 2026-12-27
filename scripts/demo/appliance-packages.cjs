const models = require("./appliance-catalogue.json");
const { createHash } = require("node:crypto");
const uuid = (key) => {
  const h = createHash("sha256")
    .update(`appliance-package:${key}`)
    .digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
function packageBody(model, cycle) {
  const jobs = require("./appliance-checklists.cjs")[model.categoryCode];
  if (!jobs) throw Error("Missing appliance checklist: " + model.categoryCode);
  return {
    name: `${model.categoryName} — gói ${cycle} tháng/lần`,
    durationMonths: 12,
    frequencyUnit: "MONTH",
    frequencyValue: cycle,
    occurrenceCount: 12 / cycle,
    price: cycle === 3 ? "1200000" : "600000",
    currency: "VND",
    plans: [4, 5].map((size, i) => ({
      id: uuid(`${model.modelCode}:${cycle}:plan:${i}`),
      name: i ? "Chuyên sâu" : "Cơ bản",
      occurrences: Array.from({ length: 12 / cycle }, (_, n) => n + 1).filter(
        (n) => (n - 1) % 2 === i,
      ),
      checklist: jobs
        .slice(0, size)
        .map(([action, title, instructions, optional], index) => ({
          id: uuid(`${model.modelCode}:${cycle}:check-v2:${i}:${index}`),
          action,
          title,
          instructions,
          required: true,
          allowNotApplicable: !!optional,
        })),
    })),
  };
}
async function seedApplianceCatalogue(r, manager) {
  const marker = "appliance-packages-v3";
  const catalogueMarker = "appliance-model-catalogue-v2";
  if (r.state.markers[marker]) return;
  if (!r.state.markers[catalogueMarker])
    await r.api(
      "POST",
      "/api/assets/service-catalogue/import",
      manager("HCM"),
      {
        rows: models.map(
          ({
            policyCode,
            policyVersion,
            warrantyStatus,
            startBasis,
            durationMonths,
            scope,
            coveredCauses,
            exclusions,
            customerTerms,
            ...model
          }) => ({
            ...model,
            policyCode,
            policyVersion,
            warranty: {
              status: warrantyStatus,
              startBasis,
              durationMonths,
              scope,
              coveredCauses,
              exclusions,
              customerTerms,
            },
          }),
        ),
      },
      201,
    );
  r.state.markers[catalogueMarker] = true;
  r.save();
  await syncPackages(r, manager("HCM"));
  r.state.markers[marker] = true;
  r.save();
}
function fingerprint(body) {
  const stable = (value) =>
    Array.isArray(value)
      ? value.map(stable)
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, stable(value[key])]),
          )
        : value;
  return createHash("sha256")
    .update(JSON.stringify(stable(body)))
    .digest("hex");
}
function isLegacy(code, body) {
  return (
    require("./legacy-package-fingerprints.json")[code]?.includes(
      fingerprint(body),
    ) ?? false
  );
}
async function syncPackages(r, token) {
  const counts = { created: 0, updated: 0, unchanged: 0, preserved: 0 };
  async function ensure(route, items, code, body) {
    const current = items
      .filter((row) => row.code === code)
      .sort((a, b) => b.revision - a.revision)[0];
    if (current) {
      if (current.status !== "ACTIVE") {
        counts.preserved++;
        return;
      }
      if (fingerprint(current.body) === fingerprint(body)) {
        counts.unchanged++;
        return;
      }
      if (!isLegacy(code, current.body)) {
        counts.preserved++;
        return;
      }
    }
    await r.api(
      "POST",
      route,
      token,
      { code, expectedRevision: current?.revision ?? 0, body },
      201,
    );
    counts[current ? "updated" : "created"]++;
  }
  const catalogue = await r.api(
    "GET",
    "/api/assets/service-catalogue?page=1",
    token,
  );
  for (const model of models) {
    const policy = catalogue.items.find(
      (row) => row.model?.modelCode === model.modelCode,
    );
    if (!policy) throw Error(`Seed model missing: ${model.modelCode}`);
    const route = `/api/maintenance/maintenance-packages/models/${policy.modelId}`;
    const existing = await r.api("GET", route, token);
    for (const cycle of [3, 6]) {
      const code = `BT-${model.modelCode}-${cycle}T`;
      await ensure(route, existing.items, code, packageBody(model, cycle));
    }
  }
  for (const fixture of require("./catalog.cjs").plans) {
    const selected = require("./reception-fixtures.cjs").selectedPackage(
      require("./catalog.cjs").equipment.find(
        (row) => row.id === fixture.equipmentId,
      ).modelId,
    );
    const modelId = require("./catalog.cjs").equipment.find(
      (row) => row.id === fixture.equipmentId,
    ).modelId;
    const route = `/api/maintenance/maintenance-packages/models/${modelId}`;
    const existing = await r.api("GET", route, token);
    await ensure(route, existing.items, selected.code, selected.body);
  }
  return counts;
}
module.exports = {
  seedApplianceCatalogue,
  packageBody,
  models,
  syncPackages,
  fingerprint,
  isLegacy,
};
