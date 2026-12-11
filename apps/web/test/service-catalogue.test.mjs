import test from "node:test";
import assert from "node:assert/strict";
import appliances from "../../../scripts/demo/appliance-catalogue.json" with { type: "json" };
import catalog from "../../../scripts/demo/seller-catalog.json" with { type: "json" };
import { webTab, hooks, nodes } from "./helpers/web-tab.mjs";

function files() {
  const tab = webTab(async () => {
    throw Error("Unexpected fetch");
  });
  const workbook = tab.load("features/equipment/handover-file.ts", {
    "../../../../../scripts/demo/seller-catalog.json": catalog,
    "../../../../../scripts/demo/appliance-catalogue.json": appliances,
  });
  const parser = tab.load("features/equipment/service-catalogue-file.ts", {
    "./handover-file": workbook,
  });
  return {
    ...workbook,
    ...parser,
    spreadsheet: tab.load("features/equipment/spreadsheet.ts"),
  };
}
test("two files import model-only policies then handed-over serials across seven appliance types", () => {
  const f = files(), catalogue = f.serviceCatalogueWorkbook(true), handover = f.serviceHandoverWorkbook(true);
  const book = Object.fromEntries(catalogue.map(sheet => [sheet.name, sheet.rows]));
  const imported = f.catalogueImportRows(book);
  assert.equal(imported.length, 14);
  assert.equal(new Set(imported.map(row => row.categoryCode)).size, 7);
  assert.ok(imported.every(row => !('serialNumber' in row) && row.warranty.durationMonths));
  assert.ok(!catalogue.some(sheet => sheet.name === 'Danh mục serial' || sheet.name === 'Thiết bị bàn giao'));
  const devices = handover.find(sheet => sheet.name === 'Thiết bị bàn giao').rows;
  assert.equal(devices.length, 50);
  assert.ok(devices.every(row => row.sellerHandoverStatus === 'DELIVERED' && row.warrantySource === 'CATALOGUE'));
  assert.ok(devices.some(row => !row.maintenancePackageCode));
  assert.ok(devices.every(row => imported.some(model => model.modelCode === row.modelCode)));
  assert.ok(devices.every(row => row.serialNumber.length === 12));
  const saved = new TextDecoder().decode(f.spreadsheet.makeXlsxWorkbook(handover));
  assert.ok(saved.includes('>000002601000</t>'));
  assert.ok(saved.includes('>0900000051</t>'));
});
test('model catalogue rejects duplicate models and missing input sheet', () => {
  const f = files(), book = Object.fromEntries(f.serviceCatalogueWorkbook(true).map(sheet => [sheet.name, sheet.rows]));
  book['Model và bảo hành'].push(book['Model và bảo hành'][0]);
  assert.throws(() => f.catalogueImportRows(book), /trùng model/);
  assert.throws(() => f.catalogueImportRows({}), /Cần sheet/);
});

test('package editor preserves comma-separated visit assignments and submits both work plans', async () => {
  const h = hooks(), tab = webTab(async () => { throw Error('Unexpected fetch'); }), calls = [];
  const Component = tab.load('routes/ServiceCataloguePage.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx, 'react-router-dom': { Link: 'a' },
    '../api/client': { api: { maintenance: async (path, options) => { calls.push({ path, ...options }); return {}; } } },
    '../auth/session': { ...tab.session, useSession: () => ({ profile: { roles: ['SERVICE_MANAGER'] } }) },
    './registration-data': { errorText: error => error.message, useDirectory: (_area, path) => ({ loading: false, error: '', value: path?.startsWith('/equipment-models?') ? { items: [{ id: 'model', name: 'Model test' }] } : { items: [], total: 0 } }) },
    './registration-shared': { SetupPage: 'page', LoadState: 'load' },
    '../features/equipment/service-catalogue-file': {}, '../features/equipment/spreadsheet': {},
    './equipment-registration.css': {}, './service-catalogue.css': {},
  }).ServiceCataloguePage;
  const render = () => h.render(Component);
  const control = (label, index = 0) => {
    const item = nodes(render(), node => node.type === 'label' && Array.isArray(node.props.children) && node.props.children.filter(value => typeof value === 'string' || typeof value === 'number').join('').trim() === label)[index];
    assert.ok(item, `Missing label: ${label}`);
    return nodes(item, node => ['input','select','textarea'].includes(node.type))[0];
  };
  const change = (label, value, index = 0) => control(label, index).props.onChange({ target: { value } });
  change('Model', 'model'); change('Mã gói', 'BT-TEST'); change('Tên gói', 'Gói test');
  change('Giá trọn gói (VND/thiết bị)', '1200000');
  change('Tên kế hoạch', 'Cơ bản'); change('Kỳ áp dụng (ví dụ 1,3)', '1,3'); change('Công việc 1', 'Vệ sinh');
  assert.equal(control('Kỳ áp dụng (ví dụ 1,3)').props.value, '1,3');
  nodes(render(), node => node.type === 'button' && node.props.children === 'Thêm kế hoạch công việc')[0].props.onClick();
  change('Tên kế hoạch', 'Chuyên sâu', 1); change('Kỳ áp dụng (ví dụ 1,3)', '2,4', 1); change('Công việc 1', 'Đo thông số', 1);
  await nodes(render(), node => node.type === 'form')[0].props.onSubmit({ preventDefault() {} });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, '/maintenance-packages/models/model');
  assert.equal(calls[0].body.code, 'BT-TEST');
  assert.equal(calls[0].body.expectedRevision, 0);
  assert.deepEqual(Array.from(calls[0].body.body.plans[0].occurrences), [1,3]);
  assert.deepEqual(Array.from(calls[0].body.body.plans[1].occurrences), [2,4]);
  assert.equal(calls[0].body.body.price, '1200000');
});
