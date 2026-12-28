import { loadCatalogueDemo } from "./helpers/catalogue-demo.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import appliances from "../../../scripts/demo/appliance-catalogue.json" with { type: "json" };
import { webTab, hooks, nodes, settle } from "./helpers/web-tab.mjs";

function files() {
  const tab = webTab(async () => {
    throw Error("Unexpected fetch");
  });
  const workbook = tab.load("features/equipment/handover-file.ts", {
    "../../../../../scripts/demo/appliance-catalogue.json": appliances,
  });
  const parser = tab.load("features/equipment/service-catalogue-file.ts", {
    "./handover-file": workbook,
  });
  return {
    ...workbook,
    ...parser,
    ...loadCatalogueDemo(tab),
    spreadsheet: tab.load("features/equipment/spreadsheet.ts"),
  };
}
test("current demo files add model policies then six handed-over devices against seeded and new models", () => {
  const f = files(),
    catalogue = f.catalogueDemoWorkbook(),
    handover = f.handoverDemoWorkbook();
  const book = Object.fromEntries(
    catalogue.map((sheet) => [sheet.name, sheet.rows]),
  );
  const imported = f.catalogueImportRows(book);
  assert.equal(imported.length, 4);
  assert.equal(new Set(imported.map((row) => row.categoryCode)).size, 3);
  assert.ok(
    imported.every(
      (row) => !("serialNumber" in row) && row.warranty.durationMonths,
    ),
  );
  assert.ok(
    !catalogue.some(
      (sheet) =>
        sheet.name === "Danh mục serial" || sheet.name === "Thiết bị bàn giao",
    ),
  );
  const devices = handover.find(
    (sheet) => sheet.name === "Thiết bị bàn giao",
  ).rows;
  assert.equal(devices.length, 6);
  assert.ok(
    devices.every(
      (row) =>
        (row.sellerHandoverStatus === "DELIVERED" ? !!row.actualHandoverDate : row.sellerHandoverStatus === "PENDING" && !row.actualHandoverDate) &&
        row.warrantySource === "CATALOGUE",
    ),
  );
  assert.ok(devices.some((row) => !row.maintenancePackageCode));
  assert.ok(
    devices.every((row) =>
      [...appliances, ...imported].some((model) => model.modelCode === row.modelCode),
    ),
  );
  assert.ok(devices.every((row) => row.serialNumber.length === 12));
  const saved = new TextDecoder().decode(
    f.spreadsheet.makeXlsxWorkbook(handover),
  );
  assert.ok(saved.includes(">000009360001</t>"));
  assert.ok(saved.includes(">AP-HCM</t>"));
});
test("model catalogue rejects duplicate models and missing input sheet", () => {
  const f = files(),
    book = Object.fromEntries(
      f.serviceCatalogueWorkbook(true).map((sheet) => [sheet.name, sheet.rows]),
    );
  book["Model và bảo hành"].push(book["Model và bảo hành"][0]);
  assert.throws(() => f.catalogueImportRows(book), /trùng model/);
  assert.throws(() => f.catalogueImportRows({}), /Cần sheet/);
});

test("catalogue drilldown preserves mapped filters, all tabs reset them, and model detail keeps a return URL", () => {
  const env = { DEV: false };
  const roles = ["SERVICE_MANAGER"];
  const h = hooks(),
    tab = webTab(async () => {
      throw Error("Unexpected fetch");
    }, env);
  let params = new URLSearchParams();
  const paths = [];
  let summaryState = { loading: false, error: "", value: { manufacturers: 501, categories: 702, models: 1300 } };
  const brand = {
      id: "brand-1",
      name: "Samsung",
      code: "SAMSUNG",
      status: "ACTIVE",
    },
    category = { id: "cat-1", name: "Tivi", code: "TIVI", status: "ACTIVE" };
  const model = {
    id: "model-1",
    name: "Tivi Samsung",
    modelCode: "TV-01",
    manufacturerName: "Samsung",
    categoryName: "Tivi",
    equipmentCount: 0,
    status: "ACTIVE",
  };
  const Component = tab.load("routes/ServiceCataloguePage.tsx", {
    react: h.react,
    "react/jsx-runtime": h.jsx,
    "react-router-dom": {
      Link: "a",
      useSearchParams: () => [
        params,
        (next) => {
          params = new URLSearchParams(next);
        },
      ],
    },
    "lucide-react": { Eye: "eye", ArrowRight: "arrow", Upload: "upload" },
    "../components/Badges": { StatusBadge: "badge" },
    "../features/workspace/TableToolbar": { default: "toolbar" },
    "../features/workspace/ServiceDetailUI": { ServiceCard: "card" },
    "../auth/session": {
      useSession: () => ({ profile: { roles } }),
    },
    "./registration-data": {
      useDirectory: (_area, path) => {
        if (path) paths.push(path);
        if (path === "/equipment-catalog/summary") return summaryState;
        return {
          loading: false,
          error: "",
          value: path?.startsWith("/equipment-catalog/manufacturers")
            ? [brand]
            : path?.startsWith("/equipment-catalog/categories")
              ? path.includes("manufacturerId=")
                ? [category]
                : [category, { id: "cat-2", name: "Tủ lạnh", status: "ACTIVE" }]
              : path?.startsWith("/equipment-models?")
                ? { items: [model], total: 1 }
                : null,
        };
      },
    },
    "./registration-shared": {
      SetupPage: "page",
      LoadState: "load",
      DirectoryPagination: "pager",
    },
    "./ServiceCatalogueImportDialog": {
      ServiceCatalogueImportDialog: "import-dialog",
    },
    "./ServiceModelDetail": { ServiceModelDetail: "model-detail" },
    "./DemoPackageButton": { DemoPackageButton: "demo-packages" },
    "./equipment-registration.css": {},
    "./service-catalogue.css": {},
  }).ServiceCataloguePage;
  const render = () => h.render(Component),
    link = (text) =>
      nodes(render(), (n) => n.type === "a" && n.props.children === text)[0];
  const demoButtons = () => nodes(render().props.actions, n => n.type === "demo-packages").length;
  assert.equal(demoButtons(), 0);
  env.DEV = true;
  assert.equal(demoButtons(), 1);
  roles[0] = "TENANT_ADMIN";
  assert.equal(demoButtons(), 1);
  roles[0] = "DISPATCHER";
  assert.equal(demoButtons(), 0);
  roles[0] = "SERVICE_MANAGER";
  env.DEV = false;
  const visit = (url) => {
    params = new URLSearchParams(url.split("?")[1]);
  };
  assert.equal(nodes(render(), (n) => n.type === "import-dialog").length, 0);
  const totals = () => nodes(nodes(render(), n => n.props['aria-label'] === 'Tổng số danh mục')[0], n => n.type === 'strong').map(n => n.props.children);
  assert.deepEqual(totals(), ['501', '702', '1.300']);
  const readySummary = summaryState;
  summaryState = { value: null, loading: true, error: '' };
  assert.deepEqual(totals(), ['…', '…', '…']);
  summaryState = { value: null, loading: false, error: 'Unavailable' };
  assert.deepEqual(totals(), ['—', '—', '—']);
  summaryState = readySummary;

  assert.equal(
    nodes(
      render(),
      (n) => n.type === "a" && n.props.to?.includes("/app/equipment?import="),
    ).length,
    0,
  );
  visit(link("Samsung").props.to);
  render();
  assert.equal(params.get("manufacturerId"), "brand-1");
  assert.ok(paths.at(-1).includes("manufacturerId=brand-1"));
  assert.deepEqual(totals(), ['501', '702', '1.300']);
  visit(link("Tivi").props.to);
  render();
  assert.equal(params.get("manufacturerId"), "brand-1");
  assert.equal(params.get("categoryId"), "cat-1");
  assert.ok(
    paths.at(-1).includes("manufacturerId=brand-1") &&
      paths.at(-1).includes("categoryId=cat-1"),
  );
  assert.ok(
    nodes(
      render(),
      (n) =>
        n.type === "td" &&
        n.props.className === "service-catalogue-device-count" &&
        n.props.children === 0,
    ).length,
  );
  model.equipmentCount = 12;
  assert.ok(
    nodes(
      render(),
      (n) =>
        n.type === "td" &&
        n.props.className === "service-catalogue-device-count" &&
        n.props.children === 12,
    ).length,
  );
  visit(link("Tivi Samsung").props.to);
  const detail = nodes(render(), (n) => n.type === "model-detail")[0];
  assert.equal(detail.props.modelId, "model-1");
  assert.ok(
    detail.props.back.includes("manufacturerId=brand-1") &&
      detail.props.back.includes("categoryId=cat-1"),
  );
  visit(detail.props.back);
  visit(link("Tất cả loại").props.to);
  render();
  assert.equal(params.get("manufacturerId"), null);
  assert.equal(params.get("categoryId"), null);
  assert.ok(link("Tủ lạnh"));
  params.set("manufacturerId", "brand-1");
  params.set("categoryId", "cat-1");
  visit(link("Tất cả model").props.to);
  render();
  assert.equal(params.get("manufacturerId"), null);
  assert.equal(params.get("categoryId"), null);
  const open = nodes(
    render().props.actions,
    (n) =>
      n.type === "button" &&
      Array.isArray(n.props.children) &&
      n.props.children.includes("Nhập model và bảo hành"),
  )[0];
  open.props.onClick();
  const popup = nodes(render(), (n) => n.type === "import-dialog")[0];
  assert.ok(popup);
  popup.props.close();
  assert.equal(nodes(render(), (n) => n.type === "import-dialog").length, 0);
});

test("model detail shows manufacturer, category, name and warranty and enables package management for tenant admin", () => {
  const h = hooks(),
    tab = webTab(async () => {
      throw Error("Unexpected fetch");
    });
  const Component = tab.load("routes/ServiceModelDetail.tsx", {
    "lucide-react": { Plus: "plus" },
    "./ServicePackageEditor": { ServicePackageEditor: "package-editor" },
    react: h.react,
    "react/jsx-runtime": h.jsx,
    "../components/Badges": { StatusBadge: "badge" },
    "../features/workspace/ServiceDetailUI": {
      ServiceCard: "card",
      ServiceFacts: "facts",
    },
    "../api/client": { api: {} },
    "../auth/session": {
      ...tab.session,
      useSession: () => ({ profile: { roles: ["TENANT_ADMIN"] } }),
    },
    "./registration-data": {
      errorText: (e) => e.message,
      useDirectory: (_area, path) => ({
        loading: false,
        error: "",
        value: path.startsWith("/equipment-models/")
          ? {
              id: "model",
              name: "Tên model dài ".repeat(15),
              status: "ACTIVE",
              manufacturerName: "Samsung",
              categoryName: "Tivi",
              modelCode: "TV-01",
            }
          : path.startsWith("/service-catalogue?")
            ? {
                items: [
                  {
                    code: "BH-01",
                    revision: "1",
                    body: {
                      status: "YES",
                      startBasis: "HANDOVER",
                      durationMonths: "24",
                      scope: "Nội dung dài ".repeat(100),
                    },
                  },
                ],
              }
            : { items: [] },
      }),
    },
    "./registration-shared": { SetupPage: "page", LoadState: "load" },
  }).ServiceModelDetail;
  const tree = h.render(Component, {
    modelId: "model",
    back: "/app/service-catalogue?view=models",
  });
  const facts = nodes(tree, (n) => n.type === "facts")[0].props.items;
  assert.equal(facts.find((f) => f.label === "Hãng sản xuất").value, "Samsung");
  assert.equal(facts.find((f) => f.label === "Loại thiết bị").value, "Tivi");
  assert.ok(facts.find((f) => f.label === "Tên model").value);
  assert.ok(
    nodes(
      tree,
      (n) => n.type === "card" && n.props.title === "Chính sách bảo hành",
    ).length,
  );
  assert.ok(
    nodes(
      tree,
      (n) => n.type === "card" && n.props.title === "Gói bảo trì theo model",
    ).length,
  );
  const packageCard = nodes(tree, n => n.type === "card" && n.props.title === "Gói bảo trì theo model")[0];
  assert.equal(packageCard.props.actions.type, "button");
  packageCard.props.actions.props.onClick();
  const opened = h.render(Component, { modelId: "model", back: "/app/service-catalogue" });
  assert.equal(nodes(opened, n => n.type === "package-editor").length, 1);
});

test("import popup has only model warranty download, previews before enabling import, and displays the committed result", async () => {
  const h = hooks(),
    tab = webTab(async () => {
      throw Error("Unexpected fetch");
    });
  let previewDone;
  const calls = [];
  let imported = 0;
  const result = {
    summary: {
      manufacturersCreated: 1,
      categoriesCreated: 1,
      modelsCreated: 2,
      modelsExisting: 2,
      warrantiesCreated: 2,
      warrantiesUpdated: 1,
      warrantiesUnchanged: 1,
    },
    manufacturersCreated: [
      { id: "brand", code: "NEW-BRAND", name: "Hãng mới" },
    ],
    categoriesCreated: [{ id: "type", code: "NEW-TYPE", name: "Loại mới" }],
    results: [
      {
        row: 2,
        modelId: "old",
        modelCode: "TV-01",
        modelName: "Tivi cũ",
        modelStatus: "EXISTING",
        warrantyStatus: "UPDATED",
        policyCode: "BH-01",
        policyVersion: "2",
        previousPolicy: { code: "BH-01", version: "1" },
      },
      {
        row: 3,
        modelId: "same",
        modelCode: "TV-02",
        modelName: "Tivi giữ nguyên",
        modelStatus: "EXISTING",
        warrantyStatus: "UNCHANGED",
        policyCode: "BH-02",
        policyVersion: "1",
      },
      {
        row: 4,
        modelId: "new-1",
        modelCode: "TV-03",
        modelName: "Tivi mới",
        modelStatus: "CREATED",
        warrantyStatus: "CREATED",
        policyCode: "BH-03",
        policyVersion: "1",
      },
      {
        row: 5,
        modelId: "new-2",
        modelCode: "TV-04",
        modelName: "Tivi mới khác",
        modelStatus: "CREATED",
        warrantyStatus: "CREATED",
        policyCode: "BH-04",
        policyVersion: "1",
      },
    ],
  };
  const Result = tab.load("routes/ServiceCatalogueImportResult.tsx", {
    "react-router-dom": { Link: "a" },
    "react/jsx-runtime": h.jsx,
    "../components/Badges": { StatusBadge: "badge" },
  }).ServiceCatalogueImportResult;
  const Component = tab.load("routes/ServiceCatalogueImportDialog.tsx", {
    "./ServiceCatalogueImportResult": { ServiceCatalogueImportResult: Result },
    react: h.react,
    "react/jsx-runtime": h.jsx,
    "lucide-react": { Download: "download", Upload: "upload" },
    "./administration-ui": { AdminDialog: "dialog" },
    "../api/client": {
      api: {
        assetM2: async (path, options) => {
          calls.push({ path, options });
          return path.endsWith("/preview")
            ? new Promise((resolve) => {
                previewDone = resolve;
              })
            : result;
        },
      },
    },
    "../auth/session": {
      ...tab.session,
      useSession: () => ({ profile: { roles: ["TENANT_ADMIN"] } }),
    },
    "./registration-data": { errorText: (e) => e.message },
    "../features/equipment/ExcelImportReview": { ExcelImportReview: "excel-review" },
    "../features/equipment/catalogue-demo": loadCatalogueDemo(tab),
    "../features/equipment/service-catalogue-file": {
      catalogueImportRows: () => [
        {
          modelCode: "TV-01",
          policyCode: "BH-01",
          policyVersion: "1",
          warranty: { status: "YES" },
        },
      ],
    },
    '../features/equipment/excel-import.css': {},
      "../features/equipment/spreadsheet": {
      parseXlsxWorkbook: async () => ({}),
    },
  }).ServiceCatalogueImportDialog;
  const render = () =>
    h.render(Component, {
      close() {},
      onImported() {
        imported++;
      },
    });
  const confirm = () =>
    nodes(
      render(),
      (n) =>
        n.type === "button" &&
        n.props.children === "Xác nhận 1 dòng hợp lệ",
    )[0];
  const check = () => nodes(render(), (n) =>
    n.type === "button" && n.props.children === "Kiểm tra danh sách",
  )[0];
  assert.equal(check().props.disabled, true);
  assert.equal(
    nodes(
      render(),
      (n) =>
        n.type === "button" &&
        n.props.children === "Tải file bảo hành model",
    ).length,
    1,
  );
  assert.equal(JSON.stringify(render()).includes("Tải file 02"), false);
  const upload = (file) =>
    nodes(
      render(),
      (n) => n.type === "input" && n.props.type === "file",
    )[0].props.onChange({ target: { files: [file] } });
  upload({ name: "wrong.txt", size: 20 });
  assert.equal(nodes(render(), (n) => n.props.role === "alert").length, 1);
  assert.equal(calls.length, 0);
  upload({ name: "models.xlsx", size: 100 });
  assert.equal(check().props.disabled, false);
  assert.equal(confirm(), undefined);
  assert.equal(calls.length, 0);
  check().props.onClick();
  await settle();
  assert.equal(nodes(render(), (n) => n.type === "dialog")[0].props.busy, true);
  assert.equal(calls[0].path, "/service-catalogue/preview");
  previewDone({ valid: false, count: 1, errors: [{ row: 2, message: "Cần tăng phiên bản." }] });
  await settle();
  assert.equal(confirm(), undefined);
  assert.equal(nodes(render(), (n) => n.type === "excel-review")[0].props.rows[0].status, "Cần sửa");
  upload({ name: "models-fixed.xlsx", size: 100 });
  assert.equal(nodes(render(), (n) => n.type === "excel-review").length, 0);
  check().props.onClick();
  await settle();
  previewDone({ valid: true, count: 1, errors: [] });
  await settle();
  assert.equal(confirm().props.disabled, false);
  confirm().props.onClick();
  await settle();
  assert.equal(calls[2].path, "/service-catalogue/import");
  assert.equal(imported, 1);
  assert.equal(
    nodes(render(), (n) => n.type === "button" && n.props.children === "Đóng")
      .length,
    1,
  );
  const text = (tree) => {
    if (Array.isArray(tree)) return tree.map(text).join("");
    if (tree && typeof tree === "object") return text(tree.props?.children);
    return tree ?? "";
  };
  const renderedResult = () => {
    const child = nodes(render(), (n) => n.type === Result)[0];
    return Result(child.props);
  };
  const summary = nodes(
    renderedResult(),
    (n) => n.props.className === "service-catalogue-import-summary",
  )[0];
  const summaryBody = nodes(summary, (n) => n.type === "tbody")[0];
  assert.equal(
    nodes(
      renderedResult(),
      (n) => n.type === "a" && n.props.to === "/dashboard?tab=model-setup",
    ).length,
    1,
  );
  assert.deepEqual(nodes(summaryBody, (n) => n.type === "tr").map(text), [
    "Hãng1——",
    "Loại thiết bị1——",
    "Model22—",
    "Chính sách bảo hành211",
  ]);
  const models = () =>
    nodes(
      renderedResult(),
      (n) => n.props.className === "service-catalogue-import-models",
    )[0];
  const modelRows = () =>
    nodes(
      nodes(models(), (n) => n.type === "tbody")[0],
      (n) => n.type === "tr",
    );
  assert.equal(modelRows().length, 4);
  assert.ok(text(modelRows()[0]).includes("1 → 2"));
  assert.deepEqual(
    nodes(modelRows()[0], (n) => n.type === "badge").map((n) => n.props.label),
    ["Đã có", "Cập nhật"],
  );
  assert.deepEqual(
    nodes(modelRows()[1], (n) => n.type === "badge").map((n) => n.props.label),
    ["Đã có", "Giữ nguyên"],
  );
  assert.deepEqual(
    nodes(modelRows()[2], (n) => n.type === "badge").map((n) => n.props.label),
    ["Tạo mới", "Tạo mới"],
  );
  assert.equal(nodes(renderedResult(), (n) => n.type === "details").length, 2);
  result.summary = {
    manufacturersCreated: 0,
    categoriesCreated: 0,
    modelsCreated: 0,
    modelsExisting: 4,
    warrantiesCreated: 0,
    warrantiesUpdated: 0,
    warrantiesUnchanged: 4,
  };
  result.results = result.results.map((row) => ({
    ...row,
    modelStatus: "EXISTING",
    warrantyStatus: "UNCHANGED",
    previousPolicy: undefined,
  }));
  result.manufacturersCreated = [];
  result.categoriesCreated = [];
  assert.ok(
    text(renderedResult()).includes(
      "Model và bảo hành trong file đã có trong hệ thống. Không tạo trùng dữ liệu.",
    ),
  );
  assert.equal(
    nodes(
      renderedResult(),
      (n) => n.type === "a" && n.props.to === "/dashboard?tab=model-setup",
    ).length,
    0,
  );
  assert.equal(nodes(renderedResult(), (n) => n.type === "details").length, 0);
  assert.equal(modelRows().length, 4);
});
