import { loadCatalogueDemo } from "./helpers/catalogue-demo.mjs";
import applianceModels from "../../../scripts/demo/appliance-catalogue.json" with { type: "json" };
import test from "node:test";
import assert from "node:assert/strict";
import { hooks, nodes, webTab } from "./helpers/web-tab.mjs";
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("QR scan offers a scoped sign-in when public lookup is unavailable and keeps active public forms", async () => {
  for (const [status, profile, canReport] of [
    [404, null, false],
    [404, { userType: "CUSTOMER" }, false],
    [200, null, true],
    [200, null, false],
  ]) {
    const tab = webTab(async () => Response.json({
      openIssues: [], issueTypes: ["Sự cố khác"], cooldowns: {}, name: "Máy bơm", model: "MB-1", warrantyStatus: "IN_WARRANTY",
      formToken: canReport ? "fixture" : null, formExpiresAt: canReport ? "2030-01-01" : null,
    }, { status }));
    const h = hooks();
    const { PublicQrLandingPage } = tab.load("routes/MinhAssetUx.tsx", { './location-order': tab.load('routes/location-order.ts'),
      "../features/reports/useBranches": { useBranches: () => ({items: []}) },
      react: h.react,
      "react/jsx-runtime": h.jsx,
      "react-router-dom": { Link: "link", Navigate: "navigate", useParams: () => ({ token: "sample-token" }) },
      "../api/client": tab.client,
      "../api/config": tab.config,
      "../auth/session": { ...tab.session, useSession: () => ({ profile }) },
      "./registration-shared": {},
      "./registration-data": {},
      "../components/Badges": {},
      "./administration-ui": {},
      "../features/equipment/spreadsheet": {},
      "../features/equipment/handover-file": {},
      "../features/equipment/catalogue-demo": {},
      "../features/equipment/import-error-files": {},
      "./minh-asset-ux.css": {},
      "../features/equipment/excel-import.css": {},
    }, { setInterval: () => 1, clearInterval() {} });
    const { type, props } = h.render(PublicQrLandingPage);
    h.render(type, props);
    await settle();
    const tree = h.render(type, props);
    const secure = "/portal/qr/sample-token/secure";
    if (profile) {
      assert.equal(tree.type, "navigate");
      assert.equal(tree.props.to, secure);
    } else {
      assert.equal(nodes(tree, (n) => n.type === "link" && n.props.to === secure).length, 1);
      assert.equal(nodes(tree, (n) => n.type === "form" && n.props.className === "minh-intake-form").length, canReport ? 1 : 0);
      assert.equal(nodes(tree, n => n.props.className === "qr-history qr-track").length, status === 200 ? 1 : 0);
      assert.equal(nodes(tree, (n) => n.props.role === "alert").length, 0);
      const guidedLink = nodes(tree, (n) => n.props.className === "minh-qr-open");
      assert.equal(guidedLink.length, status === 404 ? 1 : 0);
    }
    h.unmount();
  }
});

test('customer site picker renders the real array contract, searches locally and reports bad responses without crashing', () => {
  const tab = webTab(async () => { throw new Error('Unexpected fetch'); });
  const h = hooks(), paths = [];
  let response = [
    { id: 'site-hcm', code: 'HCM', name: 'Cơ sở Hồ Chí Minh', status: 'ACTIVE' },
    { id: 'site-dn', code: 'DN', name: 'Cơ sở Đà Nẵng', status: 'ACTIVE' },
    { id: 'inactive', code: 'OLD', name: 'Cơ sở cũ', status: 'INACTIVE' },
  ];
  const { DirectoryPicker } = tab.load('routes/registration-shared.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx,
    '../api/client': tab.client,
    '../auth/session': tab.session,
    '../components/PageTitle': { PageTitle: 'page-title' },
    './registration-data': {
      errorText: error => error.message,
      useDirectory: (_area, path) => {
        paths.push(path);
        return { value: response, loading: false, error: '' };
      },
    },
  });
  const selected = [];
  const props = { label: 'Địa điểm khách hàng', area: 'organization', path: '/customers/customer/sites',
    selected: '', responseShape: 'list', onChange: id => selected.push(id) };
  let tree = h.render(DirectoryPicker, props);
  assert.equal(paths[0], '/customers/customer/sites');
  assert.deepEqual(nodes(tree, n => n.type === 'option').map(n => n.props.value), ['', 'site-hcm', 'site-dn']);
  nodes(tree, n => n.type === 'select')[0].props.onChange({ target: { value: 'site-dn' } });
  assert.deepEqual(selected, ['site-dn']);
  nodes(tree, n => n.type === 'input')[0].props.onChange({ target: { value: 'Đà Nẵng' } });
  tree = h.render(DirectoryPicker, props);
  nodes(tree, n => n.type === 'button' && n.props.children === 'Tìm')[0].props.onClick();
  tree = h.render(DirectoryPicker, props);
  assert.deepEqual(nodes(tree, n => n.type === 'option').map(n => n.props.value), ['', 'site-dn']);
  assert.equal(nodes(tree, n => n.props.className === 'registration-pagination').length, 0);
  nodes(tree, n => n.type === 'input')[0].props.onChange({ target: { value: 'HCM' } });
  tree = h.render(DirectoryPicker, props);
  let prevented = false;
  nodes(tree, n => n.type === 'input')[0].props.onKeyDown({
    key: 'Enter', nativeEvent: { isComposing: false }, preventDefault: () => { prevented = true; },
  });
  assert.equal(prevented, true);
  tree = h.render(DirectoryPicker, props);
  assert.deepEqual(nodes(tree, n => n.type === 'option').map(n => n.props.value), ['', 'site-hcm']);
  assert.ok(paths.every(path => path === '/customers/customer/sites'));
  response = { unexpected: true };
  tree = h.render(DirectoryPicker, props);
  assert.equal(nodes(tree, n => n.type === 'select')[0].props.disabled, true);
  assert.ok(nodes(tree, n => n.props.error?.includes('không đúng định dạng')).length);
});

test("part prices are read-only and only inventory staff see cost", () => {
  const tab = webTab(), h = hooks();
  const { PartPricing } = tab.load("features/inventory/PartPricing.tsx", {
    "react/jsx-runtime": h.jsx,
    "./prices": tab.load("features/inventory/prices.ts"),
    "../workspace/ServiceDetailUI": { ServiceCard: "card", ServiceFacts: "facts" },
  });
  for (const canManage of [true, false]) {
    const tree = h.render(PartPricing, { part: { standardPrice: "100", costPrice: "70", currency: "VND" }, canManage });
    assert.equal(tree.props.actions, undefined);
    assert.equal(nodes(tree, n => n.type === "form").length, 0);
    const facts = nodes(tree, n => n.type === "facts")[0].props.items;
    assert.equal(facts.length, canManage ? 2 : 1);
    assert.equal(facts[0].value, "100 VND");
  }
});

test("an interrupted bulk import survives navigation and retries the original command with the same key", async () => {
  const storage = new Map(),
    calls = [], downloads = [];
  function mount(finish = false) {
    const tab = webTab(
        async () => {
          throw new Error("Unexpected fetch");
        },
        {},
        storage,
      ),
      h = hooks();
    const spreadsheet = tab.load('features/equipment/spreadsheet.ts');
    const { BulkHandoverPage } = tab.load("routes/MinhAssetUx.tsx", { './location-order': tab.load('routes/location-order.ts'), "./administration-ui": { AdminDialog: "bulk-dialog" },
      "../features/reports/useBranches": { useBranches: () => ({items: []}) },
      react: h.react,
      "react/jsx-runtime": h.jsx,
      "react-router-dom": { Link: "a", useParams: () => ({}) },
      "../api/client": {
        ...tab.client,
        api: {
          organization: async () => ({
            customers: [{ id: "customer", code: "C", name: "Buyer", status: "ACTIVE" }],
            sites: [{ id: "site", customerId: "customer", customerCode: "C", code: "S", status: "ACTIVE" }],
            locations: [], contacts: [],
          }),
          asset: async (path, options) => {
            if (path === '/service-catalogue/resolve') return { rows: options.body.rows.map(row => ({ row: row.sourceRow, valid: true, serviceCommitment: { warranty: { status: 'NO' }, maintenance: { status: 'NO' } } })) };
            if (path.startsWith("/equipment-models"))
              return { total: 1, items: [{ id: "model", manufacturerCode: "MFG", categoryCode: "CAT", modelCode: "MODEL", status: "ACTIVE" }] };
            if (path === "/bulk-handovers/catalog-preview")
              return { rows: options.body.rows.map(row => ({ row: row.sourceRow, valid: true, modelId: "model" })) };
            if (path === "/seller-intake/resolve-codes") return { rows: options.body.rows.map(row => row.data), errors: [] };
            if (path.endsWith("/preview"))
              return { valid: true, count: 1, rows: [{ row: 2, valid: true }] };
            calls.push({ path, options });
            if (finish) return { id: options.headers['Idempotency-Key'], status: 'IMPORTED', registrations: [], rows: [{ row: 2, valid: true, classification: 'NEW' }] };
            throw new Error("Lost response");
          },
        },
      },
      "../components/Badges": { StatusBadge: "status-badge" },
      "../api/config": tab.config,
      "../auth/session": tab.session,
      "./registration-shared": {
        DirectoryPicker: "picker",
        SetupPage: "setup-page",
      },
      "./registration-data": {
        useDirectory: () => ({}),
        errorText: (error) => error.message,
      },
      "./minh-asset-ux.css": {},
      '../features/equipment/excel-import.css': {},
      '../features/equipment/spreadsheet': { ...spreadsheet, parseXlsxWorkbook: async () => ({
        'Khách hàng và cơ sở': [{customerCode:'C',customerName:'Buyer',siteCode:'S',siteName:'Site',siteAddress:'Address'}],
        'Thiết bị bàn giao': [
          {batchCode:'LO-01',customerCode:'C',siteCode:'S',manufacturerCode:'MFG',categoryCode:'CAT',modelCode:'MODEL',assetCode:'A',serialNumber:'00023',deliveryMethod:'STORE',warrantySource:'CATALOGUE'},
          spreadsheet.withWorkbookSourceRow({batchCode:'',customerCode:'C',siteCode:'S',manufacturerCode:'MFG',categoryCode:'CAT',modelCode:'MODEL',assetCode:'FAILED',serialNumber:'00999',deliveryMethod:'STORE',warrantySource:'CATALOGUE'},4),
        ],
      }), downloadBlob: (blob, name) => downloads.push({ blob, name }) },
      '../features/equipment/import-error-files': tab.load('features/equipment/import-error-files.ts', { './spreadsheet': spreadsheet }),
    "../features/equipment/catalogue-demo": loadCatalogueDemo(tab),
      '../features/equipment/handover-file': tab.load('features/equipment/handover-file.ts', { '../../../../../scripts/demo/appliance-catalogue.json': applianceModels }),
      '../display-names': tab.load('display-names.ts'),
    });
    const root = h.render(BulkHandoverPage);
    return { h, render: () => h.render(root.type, root.props) };
  }
  const first = mount();
  let tree = first.render();
  await nodes(tree, n => n.type === "input" && n.props.type === "file")[0].props.onChange({
    target: { files: [{ name: "handover.xlsx", size: 100 }] },
  });
  tree = first.render();
  await nodes(tree, (n) => n.type === "form")[0].props.onSubmit({
    preventDefault() {},
  });
  await settle();
  tree = first.render();
  nodes(
    tree,
    (n) => n.type === "button" && String(n.props.children).startsWith("Xác nhận "),
  )[0].props.onClick();
  await settle();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.body.rows[0].serialNumber, "00023");
  assert.equal(storage.size, 1);
  first.h.unmount();
  const second = mount(true);
  tree = second.render();
  nodes(
    tree,
    (n) => n.type === "button" && n.props.children === "Gửi lại đúng lô đã lưu",
  )[0].props.onClick();
  await settle();
  assert.equal(calls.length, 2);
  assert.equal(
    calls[0].options.headers["Idempotency-Key"],
    calls[1].options.headers["Idempotency-Key"],
  );
  assert.equal(
    JSON.stringify(calls[0].options.body),
    JSON.stringify(calls[1].options.body),
  );
  assert.equal(storage.size, 0);
  const [download] = nodes(second.render(), n => n.type === 'button' && String(n.props.children).startsWith('Tải Excel ·'));
  assert.ok(download);
  download.props.onClick();
  const xml = new TextDecoder().decode(await downloads[0].blob.arrayBuffer());
  assert.match(xml, />FAILED<\/t>/);
  assert.match(xml, />00999<\/t>/);
  assert.match(xml, /Dòng trong file gốc/);
  assert.match(xml, />4<\/t>/);
  assert.doesNotMatch(xml, />00023<\/t>/);
});
