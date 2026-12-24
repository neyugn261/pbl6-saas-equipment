import seed from '../../../scripts/demo/catalog.cjs';
import { loadCatalogueDemo } from "./helpers/catalogue-demo.mjs";
import applianceModels from "../../../scripts/demo/appliance-catalogue.json" with { type: "json" };
import test from 'node:test';
import assert from 'node:assert/strict';
import { hooks, nodes, settle, webTab } from './helpers/web-tab.mjs';
const customerSheet = 'Khách hàng và cơ sở', equipmentSheet = 'Thiết bị bàn giao';
const fixture = () => ({
  [customerSheet]: ['c1', 'c2'].map((code, i) => ({ customerCode: code, customerName: `Customer ${i}`, siteCode: `s${i}`, siteName: `Site ${i}`, siteAddress: `Address ${i}`, contactCode: 'same-contact-code', contactName: `Contact ${i}` })),
  [equipmentSheet]: ['c1', 'c2'].map((code, i) => ({ batchCode: `LO-${i + 1}`, customerCode: code, siteCode: `s${i}`, manufacturerCode: 'MFG', categoryCode: 'CAT', modelCode: 'MODEL', assetCode: `A${i}`, serialNumber: `000${i}`, deliveryMethod: 'STORE', warrantySource: 'CATALOGUE', maintenanceStatus: 'NO' })),
});
const summaryCount = (tree, label) => nodes(tree, n => n.type === 'tr').find(row => nodes(row, n => n.type === 'th' && n.props.scope === 'row' && n.props.children === label).length)?.props.children[1].props.children;
const activeModel = { id: 'model', manufacturer: 'Test', name: 'Test model', category: 'Test type', manufacturerCode: 'MFG', categoryCode: 'CAT', modelCode: 'MODEL', status: 'ACTIVE' };

test('conflicting shared lot documents reject every affected device and export them together', async () => {
  const workbook = fixture();
  workbook[equipmentSheet] = [1, 2, 3].map((i) => ({ ...workbook[equipmentSheet][0], assetCode: `DOC-${i}`, serialNumber: `000${i}`, batchCode: i < 3 ? 'SHARED' : 'OTHER', documentNo: 'BB-01', documentDate: `2026-01-0${i}` }));
  const app = setup(workbook);
  await app.inspect();
  await app.click('Tải Excel · lô tiếp nhận');
  const xml = new TextDecoder().decode(await app.downloads[0].blob.arrayBuffer());
  assert.match(xml, />DOC-1<\/t>/);
  assert.match(xml, />DOC-2<\/t>/);
  assert.doesNotMatch(xml, />DOC-3<\/t>/);
  await app.click('Xác nhận 1');
  assert.deepEqual(Array.from(app.calls.find(call => call.path === '/bulk-handovers').options.body.rows, row => row.assetCode), ['DOC-3']);
});

test('catalogue errors export original rejected rows by exact error combination, and only the valid device is submitted', async () => {
  const workbook = fixture();
  workbook[equipmentSheet].push({ ...workbook[equipmentSheet][0], assetCode: 'GOOD', serialNumber: '0099' });
  workbook[equipmentSheet].forEach(row => { row.warrantySource = 'CATALOGUE'; row.maintenancePackageCode = 'BT-SAI'; row.originalNote = 'Giữ nguyên dữ liệu'; });
  workbook[equipmentSheet][1].manufacturerName = 'Tên hãng sai';
  const app = setup(workbook, { catalogueResolutions: [
    { row: 2, valid: false, issues: [{ column: 'maintenancePackageCode', message: 'Sai mã gói' }] },
    { row: 3, valid: false, issues: [{ column: 'manufacturerName', message: 'Tên hãng không khớp' }, { column: 'maintenancePackageCode', message: 'Sai mã gói' }] },
    { row: 4, valid: true, serviceCommitment: { policyCode: 'BH', policyVersion: '1', warranty: { status: 'NO' }, maintenance: { status: 'NO' } } },
  ] });
  await app.inspect();
  assert.ok(app.calls.every(c => c.area !== 'org' || c.path === '/lookups/batch'));
  const downloadButtons = () => nodes(app.render(), n => n.type === 'button' && String(n.props.children).startsWith('Tải Excel ·'));
  assert.equal(downloadButtons().length, 2);
  await app.click('Tải Excel · hãng và gói bảo trì');
  const xml = new TextDecoder().decode(await app.downloads[0].blob.arrayBuffer());
  assert.match(xml, />A1<\/t>/);
  assert.match(xml, />0001<\/t>/);
  assert.match(xml, />BT-SAI<\/t>/);
  assert.match(xml, /Tên hãng sai/);
  assert.match(xml, /Giữ nguyên dữ liệu/);
  assert.doesNotMatch(xml, />GOOD<\/t>/);
  assert.doesNotMatch(xml, /warrantyStatus phải/);
  await app.click('Xác nhận 1');
  const committed = app.calls.find(call => call.path === '/bulk-handovers').options.body.rows;
  assert.equal(committed.length, 1);
  assert.equal(committed[0].assetCode, 'GOOD');
  assert.equal(downloadButtons().length, 2);
  await app.click('Tải Excel · gói bảo trì');
  assert.match(new TextDecoder().decode(await app.downloads[1].blob.arrayBuffer()), />0000<\/t>/);
});
function setup(workbook, { loseAsset = false, failAssetBeforeCommit = false, conflict = false, models = [activeModel], capabilities, existingAssets = [], relocatedAssets = [], waitForAssetResponse, assetChanges, catalogueResolutions } = {}) {
  const h = hooks(), tab = webTab(async () => { throw Error('Unexpected fetch'); });
  const refs = { customers: [], sites: [], contacts: [], locations: [] }, calls = [], batches = new Map(), downloads = [];
  if (workbook[equipmentSheet]?.some(row => row.customerCode === 'c1')) {
    for (const [i, code] of ['c1', 'c2'].entries()) {
      refs.customers.push({ id: code, code, name: `Customer ${i}`, status: 'ACTIVE' });
      refs.sites.push({ id: 'site-' + code, customerId: code, customerCode: code, code: 's' + i, status: 'ACTIVE' });
    }
  }
  let currentWorkbook = workbook, lostAsset = false;
  const api = {
    organization: async (path, options) => {
      calls.push({ area: 'org', path, options });
      const body = options.body;
      if (path === '/lookups/batch') {
        assert.ok(Object.values(body).every(items => items.length > 0));
        return { ...refs, sites: refs.sites.filter(site => body.sites?.some(ref => ref.code === site.code && ref.customerCode === site.customerCode)) };
      }
      throw Error('Unexpected Organization API: ' + path);
    },
    asset: async (path, options) => {
      if (path === '/service-catalogue/resolve') {
        calls.push({ area: 'asset', path, options });
        return { rows: catalogueResolutions ?? options.body.rows.map(row => ({ row: row.sourceRow, valid: true, modelId: 'model', serviceCommitment: {
          source: 'SELLER_WORKBOOK', policyCode: 'BH', policyVersion: '1', warranty: { status: 'NO' }, maintenance: { status: 'NO' },
        } })) };
      }
      if (path === '/seller-intake/resolve-codes') return { rows: options.body.rows.map(row => row.data), errors: [] };
      if (path.startsWith('/equipment-models')) return { total: models.length, items: models };
      if (path === '/bulk-handovers/catalog-preview') {
        return { capabilities, rows: options.body.rows.map(({ sourceRow, modelCatalog, useModelWarranty }) => {
          const exact = models.find(model => ['manufacturerCode', 'categoryCode', 'modelCode'].every(code => model[code] === modelCatalog[code]));
          if (useModelWarranty && !exact?.modelWarranty) return { row: sourceRow, valid: false, classification: 'MISSING_INFORMATION', column: 'modelCode,warrantySource', message: 'Cần model đang dùng có chính sách bảo hành mặc định đã công bố.' };
          const candidate = models.find(model => model.manufacturer === modelCatalog.manufacturerName && model.modelCode === modelCatalog.modelCode);
          if (candidate && !exact) {
            return { row: sourceRow, valid: false, classification: 'CONFLICT', column: 'manufacturerCode,categoryCode,modelCode',
              message: `Model đã có bộ mã ${candidate.manufacturerCode} / ${candidate.categoryCode} / ${candidate.modelCode}.` };
          }
          return { row: sourceRow, valid: true, ...modelCatalog, modelId: exact?.id, modelWarranty: useModelWarranty ? exact.modelWarranty : undefined, createManufacturer: !exact, createCategory: !exact, createModel: !exact };
        }) };
      }
      calls.push({ area: 'asset', path, options });
      if (path.endsWith('/preview')) return { valid: !conflict, count: options.body.rows.length,
        rows: options.body.rows.map((row, index) => ({ row: row.sourceRow, sheet: equipmentSheet, valid: !conflict || index === 0, classification: conflict && index ? 'CONFLICT' : 'NEW', column: 'assetCode', message: 'Check owner', suggestion: 'Correct assetCode' })) };
      if (failAssetBeforeCommit && !lostAsset) { lostAsset = true; throw Error('Asset unavailable before commit'); }
      const key = options.headers['Idempotency-Key'];
      if (!batches.has(key)) batches.set(key, { id: key, status: conflict ? 'PARTIAL' : 'IMPORTED',
        ...assetChanges,
        registrations: options.body.rows.filter((_, index) => !conflict || index === 0).map(row => ({ id: `r-${row.sourceRow}`, equipmentId: row.assetCode, status: 'DRAFT' })),
        rows: options.body.rows.map((row, index) => conflict && index
          ? { row: row.sourceRow, sheet: equipmentSheet, valid: false, classification: 'CONFLICT' }
          : { row: row.sourceRow, sheet: equipmentSheet, valid: true, classification: relocatedAssets.includes(row.assetCode) ? 'UPDATED' : existingAssets.includes(row.assetCode) ? 'EXISTING' : 'NEW', registrationId: `r-${row.sourceRow}` }) });
      if (loseAsset && !lostAsset) { lostAsset = true; throw Error('Response lost after Asset commit'); }
      await waitForAssetResponse;
      return batches.get(key);
    },
  };
  const spreadsheet = tab.load('features/equipment/spreadsheet.ts');
  const component = tab.load('routes/MinhAssetUx.tsx', { './administration-ui': { AdminDialog: 'bulk-dialog' },
    react: h.react, 'react/jsx-runtime': h.jsx, 'react-router-dom': { Link: 'a', useParams: () => ({}) },
    '../api/client': { ...tab.client, api }, '../components/Badges': { StatusBadge: 'status-badge' }, '../api/config': tab.config, '../auth/session': tab.session,
    './registration-shared': { DirectoryPicker: 'picker', DirectoryPagination: 'page-controls', SetupPage: 'setup-page' },
    './registration-data': { useDirectory: () => ({}), errorText: error => error.message },
    './minh-asset-ux.css': {}, '../display-names': tab.load('display-names.ts'),
    "../features/equipment/catalogue-demo": loadCatalogueDemo(tab),
    '../features/equipment/handover-file': tab.load('features/equipment/handover-file.ts', { '../../../../../scripts/demo/appliance-catalogue.json': applianceModels }),
    '../features/equipment/excel-import.css': {},
      '../features/equipment/spreadsheet': { ...spreadsheet, parseXlsxWorkbook: async () => currentWorkbook, downloadBlob: (blob, name) => downloads.push({ blob, name }) },
    '../features/equipment/import-error-files': tab.load('features/equipment/import-error-files.ts', { './spreadsheet': spreadsheet }),
  }).BulkHandoverPage;
  const root = h.render(component), render = () => h.render(root.type, root.props);
  const click = async label => {
    const button = nodes(render(), n => n.type === 'button' && String(n.props.children).startsWith(label))[0];
    assert.ok(button, `Missing button ${label}: ${JSON.stringify(render())}`);
    assert.ok(!button.props.disabled);
    await button.props.onClick(); await settle();
  };
  const upload = file => nodes(render(), n => n.type === 'input' && n.props.type === 'file')[0].props.onChange({ target: { files: [file] } });
  const inspect = async (file = { name: 'book.xlsx', size: 100 }) => {
    await upload(file);
    await nodes(render(), n => n.type === 'form')[0].props.onSubmit({ preventDefault() {} });
    await settle();
  };
  return { refs, calls, batches, downloads, spreadsheet, render, click, inspect, upload, setWorkbook: value => { currentWorkbook = value; } };
}

test('only the current Excel templates are offered and CSV/legacy workbooks are rejected before API calls', async () => {
  const book = fixture(), app = setup(book);
  const tree = JSON.stringify(app.render());
  assert.doesNotMatch(tree, /Tải mẫu CSV|50 máy/);
  await app.click('Tải Excel demo · 6 thiết bị');
  assert.equal(app.downloads[0].name, 'SERVIO-02-Thiet-bi-khach-hang-va-goi-demo.xlsx');
  const xml = new TextDecoder().decode(await app.downloads[0].blob.arrayBuffer());
  assert.match(xml, />000009260001<\/t>/);
  assert.doesNotMatch(xml, /Điều khoản dịch vụ/);
  await app.upload({ name: 'legacy.csv', size: 100 });
  assert.match(JSON.stringify(app.render()), /Chỉ nhận file Excel/);
  assert.equal(app.calls.length, 0);
  app.setWorkbook({ ...fixture(), 'Điều khoản dịch vụ': [] });
  await app.upload({ name: 'old.xlsx', size: 100 });
  assert.match(JSON.stringify(app.render()), /mẫu nhập cũ/);
  assert.equal(app.calls.length, 0);
});

test('catalogue reception uses saved model warranty and selected package without copying manual terms', async () => {
  const book = fixture();
  book[equipmentSheet] = book[equipmentSheet].map(row => ({ ...row, warrantySource: 'CATALOGUE', warrantyStatus: '', maintenanceStatus: 'YES',
    maintenancePackageCode: 'BT-01', maintenancePackageRevision: '1', purchaseDate: '2026-12-01', actualHandoverDate: '2026-12-10', sellerHandoverStatus: 'DELIVERED' }));
  const packageBody = JSON.stringify({ name: 'Gói cơ bản', price: '1200000', plans: [{ name: 'Kiểm tra' }] });
  const resolutions = book[equipmentSheet].map((_, i) => ({ row: i + 2, valid: true, modelId: 'model', serviceCommitment: {
    source: 'SELLER_WORKBOOK', batchCode: 'PREVIEW', catalogueDeviceId: `catalogue-${i}`, policyCode: 'BH-01', policyVersion: '2',
    warranty: { status: 'YES', snapshot: { startBasis: 'HANDOVER', durationMonths: '24', scope: 'Lỗi sản xuất' } },
    maintenance: { status: 'YES', snapshot: { packageCode: 'BT-01', packageRevision: '1', packageBody, scope: 'Gói cơ bản', price: '1200000', currency: 'VND', countBasis: 'PER_EQUIPMENT', maintenanceCount: '4', frequencyUnit: 'MONTH', frequencyValue: '3' } },
  } }));
  const app = setup(book, { catalogueResolutions: resolutions });
  await app.inspect();
  assert.match(JSON.stringify(app.render()), /2 hợp lệ/);
  await app.click('Xác nhận 2 dòng hợp lệ');
  const submitted = app.calls.find(call => call.path === '/bulk-handovers').options.body.rows;
  assert.equal(submitted[0].warranty.mode, 'UNCONFIRMED'); // Backend derives actual warranty dates from the saved policy.
  assert.equal(submitted[0].serviceCommitment.batchCode, 'LO-1');
  assert.equal(submitted[0].serviceCommitment.maintenance.snapshot.packageBody, packageBody);
  assert.equal(submitted[0].serviceCommitment.maintenance.snapshot.price, '1200000');
  assert.equal(submitted[0].serviceCommitment.catalogueDeviceId, 'catalogue-0');
});

test('unknown catalogue models block reception before creating customer records', async () => {
  const book = fixture();
  const app = setup(book, { catalogueResolutions: [{ row: 2, valid: false, message: 'Serial chưa có trong danh mục' }, { row: 3, valid: false, message: 'Serial chưa có trong danh mục' }] });
  await app.inspect();
  assert.match(JSON.stringify(app.render()), /Serial chưa có trong danh mục/);
  assert.equal(nodes(app.render(), node => node.type === 'button' && String(node.props.children).startsWith('Xác nhận')).length, 0);
  assert.ok(app.calls.every(c => c.area !== 'org' || c.path === '/lookups/batch'));
});

test('the walkthrough maps six devices to seeded/new models without creating customers, contacts or sites', async () => {
  const tab = webTab(async () => { throw Error('Unexpected fetch'); });
  const sheets = loadCatalogueDemo(tab).handoverDemoWorkbook();
  const book = Object.fromEntries(sheets.map(sheet => [sheet.name, sheet.rows]));
  const data = book[equipmentSheet];
  const resolutions = data.map((row, i) => ({ row: i + 2, valid: true, modelId: `model-${row.modelCode}`, serviceCommitment: {
    source: 'SELLER_WORKBOOK', batchCode: 'PREVIEW', policyCode: `BH-${row.modelCode}`, policyVersion: '1',
    warranty: { status: 'YES', snapshot: { startBasis: 'HANDOVER', durationMonths: '24', scope: 'Lỗi sản xuất' } },
    maintenance: row.maintenanceStatus === 'YES' ? { status: 'YES', snapshot: {
      packageCode: row.maintenancePackageCode, packageRevision: '1', durationMonths: '12', scope: 'Kiểm tra định kỳ',
      price: row.maintenancePackageCode.endsWith('3T') ? '1200000' : '600000', currency: 'VND',
      countBasis: 'PER_EQUIPMENT', maintenanceCount: row.maintenancePackageCode.endsWith('3T') ? '4' : '2',
      frequencyUnit: 'MONTH', frequencyValue: row.maintenancePackageCode.endsWith('3T') ? '3' : '6',
    } } : { status: 'NO' },
  } }));
  const app = setup(book, { catalogueResolutions: resolutions });
  app.refs.customers.push({ id: 'seeded-customer', code: 'BV-AP', name: 'Bệnh viện Đa khoa An Phúc', status: 'ACTIVE' });
  for (const site of seed.sites.filter(s => ['AP-HCM', 'AP-DN'].includes(s.code))) {
    app.refs.sites.push({ ...site, customerId: 'seeded-customer', customerCode: 'BV-AP', status: 'ACTIVE' });
    for (const loc of seed.locations.filter(l => l.customerSiteId === site.id))
      app.refs.locations.push({ ...loc, siteCode: site.code, customerCode: 'BV-AP', status: 'ACTIVE' });
  }
  await app.inspect();
  await app.click('Xác nhận 6 dòng hợp lệ');
  const rows = app.calls.find(call => call.path === '/bulk-handovers').options.body.rows;
  assert.equal(rows.length, 6);
  for (const [i, row] of rows.entries()) {
    const site = seed.sites.find(s => s.code === data[i].siteCode);
    assert.equal(row.customerId, 'seeded-customer');
    assert.equal(row.customerSiteId, site.id);
    assert.equal(row.locationId, seed.locations.find(l => l.customerSiteId === site.id && l.code === data[i].locationCode).id);
  }
  assert.equal(app.refs.customers.length, 1);
  assert.ok(rows.every(row => !row.serviceCommitment.customerAdmin));
  assert.ok(app.calls.filter(c => c.area === 'org').every(c => c.path === '/lookups/batch'));
  assert.equal(rows[5].serviceCommitment.maintenance.status, 'NO');
  assert.equal(summaryCount(app.render(), 'Khách hàng đã tạo'), undefined);
});

test('import result counts new equipment, existing equipment, repeated lines without writing to Organization', async () => {
  const book = fixture();
  book[equipmentSheet].push({ ...book[equipmentSheet][0] });
  const app = setup(book, { existingAssets: ['A0'] });
  await app.inspect();
  await app.click('Xác nhận');
  const tree = app.render();
  const output = JSON.stringify(tree);
  assert.equal(summaryCount(tree, 'Thiết bị mới'), 1);
  assert.equal(summaryCount(tree, 'Dòng thiết bị trùng'), 2);
  assert.equal(summaryCount(tree, 'Khách hàng đã tạo'), undefined);
  assert.match(output, /Đã có trong hệ thống/);
  assert.match(output, /Lặp trong tệp/);
  assert.deepEqual(nodes(tree, node => node.type === 'a').map(node => node.props.to), ['/app/equipment/A1', '/app/equipment/A0']);
  assert.equal(app.refs.contacts.length, 0);
});

test('an in-flight upload shows progress until the result is ready', async () => {
  let finishUpload;
  const waitForAssetResponse = new Promise(resolve => { finishUpload = resolve; });
  const app = setup(fixture(), { waitForAssetResponse });
  await app.inspect();
  await app.click('Xác nhận');
  assert.equal(app.batches.size, 1);
  const loading = JSON.stringify(app.render());
  assert.match(loading, /Đang nhập lô thiết bị/);
  assert.doesNotMatch(loading, /Kiểm tra lô đã tạo|Gửi lại đúng lô đã lưu|Kết quả nhập lô/);
  finishUpload();
  await settle();
  const done = JSON.stringify(app.render());
  assert.match(done, /Kết quả nhập lô/);
  assert.doesNotMatch(done, /Đang nhập lô thiết bị|Kiểm tra lô đã tạo|Gửi lại đúng lô đã lưu/);
});

test('only submit the site belonging to the specified customer', async () => {
  const book = fixture(), app = setup(book);
  book[equipmentSheet][1].siteCode = 's0';
  await app.inspect();
  assert.match(JSON.stringify(app.render()), /Không tìm thấy cơ sở/);
  await app.click('Xác nhận 1 dòng hợp lệ');
  const rows = app.calls.find(call => call.path === '/bulk-handovers').options.body.rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].customerSiteId, 'site-c1');
});

test('missing customer and inactive site block both rows without creating records', async () => {
  const app = setup(fixture());
  app.refs.customers.pop();
  app.refs.sites[0].status = 'INACTIVE';
  await app.inspect();
  const text = JSON.stringify(app.render());
  assert.match(text, /Chưa có khách hàng/);
  assert.match(text, /Cơ sở đã ngừng hoạt động/);
  assert.equal(app.batches.size, 0);
});

test('reports missing maintenance permission before confirming any rows', async () => {
  const app = setup(fixture(), { capabilities: { recordWarranty: true, recordMaintenance: false } });
  await app.inspect();
  assert.match(JSON.stringify(app.render()), /cần tài khoản Quản lý dịch vụ để ghi nhận quyết định bảo trì/);
  assert.equal(nodes(app.render(), node => node.type === 'button' && String(node.props.children).startsWith('Xác nhận')).length, 0);
  assert.ok(app.calls.every(c => c.area !== 'org' || c.path === '/lookups/batch'));
});

test('Excel ignores legacy administrators and rejects invalid location hierarchies', async () => {
  const book = fixture();
  book[customerSheet][1] = { ...book[customerSheet][0], siteCode: 's2', siteName: 'Site 2', customerAdminName: 'Admin', customerAdminEmail: 'other@example.test', contactCode: '' };
  Object.assign(book[customerSheet][0], { customerAdminName: 'Admin', customerAdminEmail: 'admin@example.test' });
  Object.assign(book[equipmentSheet][1], { customerCode: 'c1', siteCode: 's2', locationCode: 'A', locationPath: 'AREA|A|Khu A>ROOM|A|Phòng 1' });
  const app = setup(book); await app.inspect();
  assert.doesNotMatch(JSON.stringify(app.render()), /cùng mã khách phải dùng một quản trị viên/);
  assert.match(JSON.stringify(app.render()), /vị trí cuối phải khớp locationCode/);
  assert.ok(app.calls.every(c => c.area !== 'org' || c.path === '/lookups/batch'));
});

test('workbook groups mismatched model codes and shows the current catalog codes without importing', async () => {
  const workbook = fixture();
  workbook[equipmentSheet].forEach(row => { row.manufacturerName = activeModel.manufacturer; });
  const app = setup(workbook, { models: [{ ...activeModel, manufacturerCode: 'ACTUAL-MFG', categoryCode: 'ACTUAL-CAT' }] });
  await app.inspect();
  const rendered = app.render();
  assert.match(JSON.stringify(rendered), /ACTUAL-MFG \/ ACTUAL-CAT \/ MODEL/);
  assert.match(JSON.stringify(rendered), /0 hợp lệ · 2 cần sửa/);
  assert.equal(nodes(rendered, n => n.type === 'button' && String(n.props.children).startsWith('Xác nhận')).length, 0);
  assert.ok(app.calls.every(call => ['/lookups/batch', '/service-catalogue/resolve'].includes(call.path)));
});

test('model defaults cannot replace imported batch terms', async () => {
  const book = fixture();
  const model = { ...activeModel, modelWarranty: { id: 'first-policy', name: 'Servio Demo', durationMonths: 12, revision: 1 } };
  for (const row of book[equipmentSheet]) Object.assign(row, { warrantySource: 'MODEL', warrantyStatus: '', purchaseDate: '2026-11-01' });
  const app = setup(book, { models: [model] });
  await app.inspect();
  assert.match(JSON.stringify(app.render()), /dùng CATALOGUE/);
  assert.equal(nodes(app.render(), n => n.type === 'button' && String(n.props.children).startsWith('Xác nhận')).length, 0);
  assert.ok(app.calls.every(c => c.area !== 'org' || c.path === '/lookups/batch'));
});

test('H3 accepts equipment-only workbooks, reports unknown sites and permits corrected reupload', async () => {
  const book = fixture(); delete book[customerSheet];
  book[equipmentSheet][1].siteCode = 'missing';
  const app = setup(book); await app.inspect();
  assert.match(JSON.stringify(app.render()), /siteCode/);
  await app.click('Xác nhận');
  assert.equal(app.calls.find(call => call.path === '/bulk-handovers').options.body.rows.length, 1);
  await app.click('Nhập lô tiếp theo');
  app.setWorkbook(fixture()); await app.inspect(); await app.click('Xác nhận');
  assert.equal(app.calls.filter(call => call.path === '/bulk-handovers').at(-1).options.body.rows.length, 2);
  assert.equal(app.refs.contacts.length, 0);
});
test('H3 retries an uncertain Asset command with its original key and reuses committed Organization records', async () => {
  const app = setup(fixture(), { loseAsset: true });
  await app.inspect(); await app.click('Xác nhận');
  assert.equal(app.refs.contacts.length, 0);
  await app.click('Gửi lại đúng lô đã lưu');
  const posts = app.calls.filter(call => call.path === '/bulk-handovers');
  assert.equal(posts.length, 2);
  assert.equal(posts[0].options.headers['Idempotency-Key'], posts[1].options.headers['Idempotency-Key']);
  assert.equal(app.batches.size, 1);
  assert.equal(summaryCount(app.render(), 'Khách hàng đã tạo'), undefined);
  await app.click('Nhập lô tiếp theo'); await app.inspect(); await app.click('Xác nhận');
  assert.equal(app.refs.customers.length, 2);
  assert.equal(app.refs.sites.length, 2);
  assert.equal(app.refs.contacts.length, 0);
});
test('H3 keeps identical contact codes separate for two customers in one workbook', async () => {
  const app = setup(fixture()); await app.inspect(); await app.click('Xác nhận');
  const rows = app.calls.find(call => call.path === '/bulk-handovers').options.body.rows;
  assert.notEqual(rows[0].customerId, rows[1].customerId);
  assert.notEqual(rows[0].customerSiteId, rows[1].customerSiteId);
  assert.deepEqual(Array.from(rows, row => row.sourceRow), [2, 3]);
  assert.equal(app.refs.contacts.length, 0);
  assert.ok(app.calls.every(c => c.area !== 'org' || c.path === '/lookups/batch'));
});
test('H3 submits valid rows even when backend reconciliation finds another row in conflict', async () => {
  const app = setup(fixture(), { conflict: true }); await app.inspect(); await app.click('Xác nhận');
  assert.equal(app.calls.filter(call => call.path === '/bulk-handovers').length, 1);
  assert.match(JSON.stringify(app.render()), /Cần sửa|CONFLICT|Check owner/);
});

test('H3 blocks both rows with conflicting owners inside the workbook', async () => {
  const book = fixture(); book[equipmentSheet][1].assetCode = book[equipmentSheet][0].assetCode;
  const app = setup(book); await app.inspect();
  assert.match(JSON.stringify(app.render()), /Cần sửa|CONFLICT|Check owner/);
  assert.equal(nodes(app.render(), n => n.type === 'button' && String(n.props.children).startsWith('Xác nhận')).length, 0);
  assert.ok(app.calls.every(c => c.area !== 'org' || c.path === '/lookups/batch'));
});

test('H3 resumes missing Asset records after Organization succeeded but Asset did not commit', async () => {
  const app = setup(fixture(), { failAssetBeforeCommit: true }); await app.inspect(); await app.click('Xác nhận');
  assert.equal(app.batches.size, 0);
  assert.equal(app.refs.customers.length, 2);
  assert.equal(app.refs.sites.length, 2);
  assert.equal(app.refs.contacts.length, 0);
  await app.click('Gửi lại đúng lô đã lưu');
  assert.equal(app.batches.size, 1);
  assert.equal(app.refs.customers.length, 2);
  assert.equal(app.refs.sites.length, 2);
  assert.equal(app.refs.contacts.length, 0);
});


test('a new workbook requires a business batch code before any mutation', async () => {
  const book = fixture(); for (const row of book[equipmentSheet]) delete row.batchCode;
  const app = setup(book); await app.inspect();
  assert.match(JSON.stringify(app.render()), /batchCode: bổ sung mã bắt buộc/);
  assert.ok(app.calls.every(c => c.area !== 'org' || c.path === '/lookups/batch'));
  assert.equal(app.calls.filter(call => call.path === '/bulk-handovers').length, 0);
});


test('import reports relocated equipment separately from new and unchanged equipment', async () => {
  const app = setup(fixture(), { relocatedAssets: ['A0'], existingAssets: ['A1'] });
  await app.inspect();
  await app.click('Xác nhận 2');
  const tree = app.render();
  assert.equal(summaryCount(tree, 'Thiết bị mới'), 0);
  assert.equal(summaryCount(tree, 'Thiết bị cập nhật vị trí'), 1);
  assert.equal(summaryCount(tree, 'Dòng thiết bị trùng'), 1);
  assert.match(JSON.stringify(tree), /Đã cập nhật vị trí/);
});
