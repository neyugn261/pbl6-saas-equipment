import seed from '../../../scripts/demo/catalog.cjs';
import { loadCatalogueDemo } from "./helpers/catalogue-demo.mjs";
import applianceModels from "../../../scripts/demo/appliance-catalogue.json" with { type: "json" };
import test from 'node:test';
import assert from 'node:assert/strict';
import { hooks, nodes, settle, webTab } from './helpers/web-tab.mjs';
const customerSheet = 'Khách hàng và cơ sở', equipmentSheet = 'Thiết bị bàn giao';
const fixture = () => ({
  [customerSheet]: ['c1', 'c2'].map((code, i) => ({ customerCode: code, customerName: `Customer ${i}`, customerAdminName: `Owner ${i}`, customerAdminEmail: `owner${i}@example.test`, siteCode: `s${i}`, siteName: `Site ${i}`, siteAddress: `Address ${i}`, contactCode: 'same-contact-code', contactName: `Contact ${i}` })),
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
  assert.equal(app.refs.customers.length, 0);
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
function setup(workbook, { admin = false, loseContact = false, loseAsset = false, failAssetBeforeCommit = false, conflict = false, models = [activeModel], capabilities, existingAssets = [], relocatedAssets = [], waitForAssetResponse, assetChanges, catalogueResolutions } = {}) {
  const h = hooks(), tab = webTab(async () => { throw Error('Unexpected fetch'); });
  const refs = { customers: [], sites: [], contacts: [], locations: [] }, calls = [], batches = new Map(), downloads = [];
  let currentWorkbook = workbook, lostContact = false, lostAsset = false;
  const api = {
    organization: async (path, options) => {
      calls.push({ area: 'org', path, options });
      const body = options.body;
      if (path === '/lookups/batch') {
        assert.ok(Object.values(body).every(items => items.length > 0));
        return { ...refs, sites: refs.sites.filter(site => body.sites?.some(ref => ref.code === site.code && ref.customerCode === site.customerCode)) };
      }
      const id = `org-${calls.length}`;
      if (path === '/customers') { const row = { id, ...body, status: 'ACTIVE' }; refs.customers.push(row); return row; }
      if (path.endsWith('/import-sites')) {
        const customerId = path.split('/')[2], customerCode = refs.customers.find(row => row.id === customerId).code;
        if (refs.sites.some(site => site.code === body.code))
          throw new tab.client.ApiError(409, 'UNIQUE_VIOLATION', 'A record with the same unique value already exists');
        const row = { id, ...body, customerId, customerCode, status: 'ACTIVE' }; refs.sites.push(row); return row;
      }
      if (path.endsWith('/import-locations')) {
        const site = refs.sites.find(row => row.id === path.split('/')[2]);
        const row = { id, ...body, customerCode: site.customerCode, siteCode: site.code, status: 'ACTIVE' };
        refs.locations.push(row); return row;
      }
      if (path.endsWith('/contacts')) {
        const customerId = path.split('/')[2], customerCode = refs.customers.find(row => row.id === customerId).code;
        const row = { id, ...body, customerId, customerCode }; refs.contacts.push(row);
        if (loseContact && !lostContact) { lostContact = true; throw Error('Connection lost after Contact commit'); }
        return row;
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
  const component = tab.load('routes/MinhAssetUx.tsx', { './location-order': tab.load('routes/location-order.ts'), './administration-ui': { AdminDialog: 'bulk-dialog' },
    react: h.react, 'react/jsx-runtime': h.jsx, 'react-router-dom': { Link: 'a', useParams: () => ({}) },
    '../api/client': { ...tab.client, api }, '../components/Badges': { StatusBadge: 'status-badge' }, '../api/config': tab.config,
    '../auth/session': { ...tab.session, useSession: () => ({profile: {id:'staff', tenantId:'tenant', roles:[admin ? 'TENANT_ADMIN' : 'SERVICE_MANAGER']}}) },
    '../features/reports/useBranches': {useBranches: enabled => ({items: enabled ? [
      {id:'a', name:'A', status:'ACTIVE'}, {id:'b', name:'B', status:'ACTIVE'}, {id:'c', name:'C', status:'INACTIVE'},
    ] : []})},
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

test('tenant admin chooses one active branch before upload and switching resets the preview', async () => {
  const book = fixture();
  book[equipmentSheet][0].soldBranchCode = 'OLD';
  book[equipmentSheet][0].serviceBranchCode = 'OTHER';
  const app = setup(book, { admin: true });
  const file = () => nodes(app.render(), n => n.type === 'input' && n.props.type === 'file')[0];
  const picker = () => nodes(app.render(), n => n.type === 'select' && n.props.required)[0];
  const choose = value => picker().props.onChange({ target: { value } });
  assert.equal(file().props.disabled, true);
  assert.deepEqual(nodes(picker(), n => n.type === 'option').map(n => n.props.value), ['', 'a', 'b']);
  await app.inspect();
  assert.equal(app.calls.length, 0);
  choose('a');
  assert.equal(file().props.disabled, false);
  await app.inspect();
  assert.match(JSON.stringify(app.render()), /Xác nhận 2/);
  choose('b');
  assert.doesNotMatch(JSON.stringify(app.render()), /book.xlsx|Xác nhận 2/);
  await app.inspect();
  await app.click('Xác nhận 2');
  for (const path of ['/bulk-handovers/preview', '/bulk-handovers']) {
    const body = app.calls.find(call => call.path === path).options.body;
    assert.equal(body.defaultSoldBranchId, 'b');
    assert.ok(body.rows.every(row => !row.soldBranchId && !row.serviceBranchId));
  }
  await app.click('Nhập lô tiếp theo');
  assert.equal(file().props.disabled, true);
});

test('only the current Excel templates are offered and CSV/legacy workbooks are rejected before API calls', async () => {
  const book = fixture(), app = setup(book);
  const tree = JSON.stringify(app.render());
  assert.doesNotMatch(tree, /Tải mẫu CSV|50 máy/);
  await app.click('Tải Excel demo · 6 thiết bị');
  assert.equal(app.downloads[0].name, 'SERVIO-02-Thiet-bi-khach-hang-va-goi-demo.xlsx');
  const xml = new TextDecoder().decode(await app.downloads[0].blob.arrayBuffer());
  assert.match(xml, />000009360001<\/t>/);
  assert.doesNotMatch(xml, /Điều khoản dịch vụ/);
  assert.doesNotMatch(xml, /soldBranchCode|serviceBranchCode/);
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
  assert.equal(app.refs.customers.length, 0);
});

test('the walkthrough maps six devices to seeded/new models and reuses the seeded customer while preparing the new representative email', async () => {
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
  const customer = seed.customers.find(c => c.code === 'BV-AP');
  app.refs.customers.push({ ...customer, status: 'ACTIVE' });
  for (const site of seed.sites.filter(s => s.customerId === customer.id)) {
    app.refs.sites.push({ ...site, customerCode: customer.code, status: 'ACTIVE' });
    for (const location of seed.locations.filter(l => l.customerSiteId === site.id)) {
      app.refs.locations.push({ ...location, customerCode: customer.code, siteCode: site.code, status: 'ACTIVE' });
    }
  }
  const originalLocations = app.refs.locations.slice();
  await app.inspect();
  await app.click('Xác nhận 6 dòng hợp lệ');
  const rows = app.calls.find(call => call.path === '/bulk-handovers').options.body.rows;
  assert.equal(rows.length, 6);
  assert.ok(rows.slice(0, 3).every(row => row.customerId === customer.id));
  assert.equal(app.refs.sites.length, 5);
  for (const [index, row] of rows.entries()) {
    const site = app.refs.sites.find(site => site.code === data[index].siteCode);
    assert.equal(row.customerSiteId, site.id);
    assert.equal(row.customerId, site.customerId);
    const seeded = originalLocations.find(l => l.customerSiteId === site.id && l.code === data[index].locationCode);
    if (seeded) assert.equal(row.locationId, seeded.id, data[index].assetCode);
    assert.ok(row.locationId);
  }
  assert.equal(app.calls.filter(c => c.path.endsWith('/import-sites')).length, 3);
  assert.equal(app.calls.filter(c => c.path.includes('manager')).length, 0);
  assert.equal(app.refs.customers.length, 2);
  assert.ok(rows.slice(3).every(row => row.serviceCommitment.customerAdmin.email === 'customer.new@demo.local'));
  assert.equal(rows[5].serviceCommitment.maintenance.status, 'NO');
  assert.equal(summaryCount(app.render(), 'Khách hàng đã tạo'), 1);
});

test('import result counts new equipment, existing equipment, repeated lines and only newly created customers', async () => {
  const book = fixture();
  book[equipmentSheet].push({ ...book[equipmentSheet][0] });
  const app = setup(book, { existingAssets: ['A0'] });
  app.refs.customers.push({ id: 'existing-customer', code: 'c1', name: 'Customer 0', status: 'ACTIVE' });
  await app.inspect();
  await app.click('Xác nhận');
  const tree = app.render();
  const output = JSON.stringify(tree);
  assert.equal(summaryCount(tree, 'Thiết bị mới'), 1);
  assert.equal(summaryCount(tree, 'Dòng thiết bị trùng'), 2);
  assert.equal(summaryCount(tree, 'Khách hàng đã tạo'), 1);
  assert.match(output, /Đã có trong hệ thống/);
  assert.match(output, /Lặp trong tệp/);
  assert.deepEqual(nodes(tree, node => node.type === 'a').map(node => node.props.to), ['/app/equipment/A1', '/app/equipment/A0']);
  const [groups] = nodes(tree, node => typeof node.type === 'function' && node.type.name === 'ImportCreatedGroups');
  assert.ok(nodes(groups.type(groups.props), node => node.type === 'a').some(node => node.props.to === `/app/customers/${app.refs.customers[1].id}`));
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

test('site codes are unique across customers and a successful first site can be reused', async () => {
  const book = fixture(), app = setup(book);
  book[customerSheet][1].siteCode = 's0';
  book[equipmentSheet][1].siteCode = 's0';
  await app.inspect();
  assert.match(JSON.stringify(app.render()), /Mã s0 được dùng cho nhiều khách hàng/);
  assert.match(JSON.stringify(app.render()), /0 hợp lệ/);
  assert.equal(app.refs.customers.length, 0);

  app.refs.customers.push({ id: 'existing-customer', code: 'c1', name: 'Customer 0', status: 'ACTIVE' });
  app.refs.sites.push({ id: 'existing-site', customerId: 'existing-customer', customerCode: 'c1', code: 's0', status: 'ACTIVE' });
  await app.inspect();
  await app.click('Xác nhận 1 dòng hợp lệ');
  assert.equal(app.calls.find(call => call.path === '/bulk-handovers').options.body.rows[0].customerSiteId, 'existing-site');
  assert.equal(app.refs.sites.length, 1);
});

test('reports the siteCode when a different customer in the database already owns it', async () => {
  const app = setup(fixture());
  app.refs.sites.push({ id: 'occupied-site', customerCode: 'other-customer', code: 's1', status: 'ACTIVE' });
  await app.inspect();
  await app.click('Xác nhận 2 dòng hợp lệ');
  const message = JSON.stringify(app.render());
  assert.match(message, /Mã cơ sở s1 đã được sử dụng trong doanh nghiệp/);
  assert.match(message, /siteCode/);
  assert.equal(app.calls.find(call => call.path === '/bulk-handovers').options.body.rows.length, 1);
});

test('reports missing maintenance permission before confirming any rows', async () => {
  const app = setup(fixture(), { capabilities: { recordWarranty: true, recordMaintenance: false } });
  await app.inspect();
  assert.match(JSON.stringify(app.render()), /cần tài khoản Quản lý dịch vụ để ghi nhận quyết định bảo trì/);
  assert.equal(nodes(app.render(), node => node.type === 'button' && String(node.props.children).startsWith('Xác nhận')).length, 0);
  assert.equal(app.refs.customers.length, 0);
});

test('Excel refuses a floor under a room before importing any records', async () => {
  const book = fixture();
  Object.assign(book[equipmentSheet][0], {
    locationCode: 'T1', locationName: 'Tầng 1', locationPath: 'ROOM|P|Phòng A>FLOOR|T1|Tầng 1',
  });
  const app = setup(book);
  await app.inspect();
  assert.match(JSON.stringify(app.render()), /Thứ tự Tòa nhà/);
  assert.equal(app.refs.locations.length, 0);
});

test('Excel rejects inconsistent administrators and invalid location hierarchies before mutation', async () => {
  const book = fixture();
  book[customerSheet][1] = { ...book[customerSheet][0], siteCode: 's2', siteName: 'Site 2', customerAdminName: 'Admin', customerAdminEmail: 'other@example.test', contactCode: '' };
  Object.assign(book[customerSheet][0], { customerAdminName: 'Admin', customerAdminEmail: 'admin@example.test' });
  Object.assign(book[equipmentSheet][1], { customerCode: 'c1', siteCode: 's2', locationCode: 'A', locationPath: 'AREA|A|Khu A>ROOM|A|Phòng 1' });
  const app = setup(book); await app.inspect();
  assert.match(JSON.stringify(app.render()), /cùng mã khách phải dùng một quản trị viên/);
  assert.match(JSON.stringify(app.render()), /vị trí cuối phải khớp locationCode/);
  assert.equal(app.refs.customers.length, 0);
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
  assert.equal(app.refs.customers.length, 0);
});

test('H3 confirms valid rows, preserves declaration diagnostics and permits corrected reupload', async () => {
  const book = fixture(); book[customerSheet][1].siteAddress = '';
  const app = setup(book); await app.inspect();
  assert.match(JSON.stringify(app.render()), /siteAddress/);
  await app.click('Xác nhận');
  assert.equal(app.refs.customers.length, 1);
  assert.equal(app.calls.find(call => call.path === '/bulk-handovers').options.body.rows.length, 1);
  assert.match(JSON.stringify(app.render()), /siteAddress/);
  await app.click('Nhập lô tiếp theo');
  app.setWorkbook(fixture()); await app.inspect(); await app.click('Xác nhận');
  assert.equal(app.refs.customers.length, 2);
  assert.equal(app.refs.sites.length, 2);
  assert.equal(app.refs.contacts.length, 2);
});
test('H3 retries an uncertain Asset command with its original key and reuses committed Organization records', async () => {
  const app = setup(fixture(), { loseContact: true, loseAsset: true });
  await app.inspect(); await app.click('Xác nhận');
  assert.equal(app.refs.contacts.length, 2);
  await app.click('Gửi lại đúng lô đã lưu');
  const posts = app.calls.filter(call => call.path === '/bulk-handovers');
  assert.equal(posts.length, 2);
  assert.equal(posts[0].options.headers['Idempotency-Key'], posts[1].options.headers['Idempotency-Key']);
  assert.equal(app.batches.size, 1);
  assert.equal(summaryCount(app.render(), 'Khách hàng đã tạo'), 2);
  await app.click('Nhập lô tiếp theo'); await app.inspect(); await app.click('Xác nhận');
  assert.equal(app.refs.customers.length, 2);
  assert.equal(app.refs.sites.length, 2);
  assert.equal(app.refs.contacts.length, 2);
});
test('H3 keeps identical contact codes separate for two customers in one workbook', async () => {
  const app = setup(fixture()); await app.inspect(); await app.click('Xác nhận');
  const rows = app.calls.find(call => call.path === '/bulk-handovers').options.body.rows;
  assert.notEqual(rows[0].customerId, rows[1].customerId);
  assert.notEqual(rows[0].customerSiteId, rows[1].customerSiteId);
  assert.deepEqual(Array.from(rows, row => row.sourceRow), [2, 3]);
  assert.equal(app.refs.contacts.length, 2);
  assert.notEqual(app.refs.contacts[0].customerId, app.refs.contacts[1].customerId);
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
  assert.equal(app.refs.customers.length, 0);
});

test('H3 resumes missing Asset records after Organization succeeded but Asset did not commit', async () => {
  const app = setup(fixture(), { failAssetBeforeCommit: true }); await app.inspect(); await app.click('Xác nhận');
  assert.equal(app.batches.size, 0);
  assert.equal(app.refs.customers.length, 2);
  assert.equal(app.refs.sites.length, 2);
  assert.equal(app.refs.contacts.length, 2);
  await app.click('Gửi lại đúng lô đã lưu');
  assert.equal(app.batches.size, 1);
  assert.equal(app.refs.customers.length, 2);
  assert.equal(app.refs.sites.length, 2);
  assert.equal(app.refs.contacts.length, 2);
});


test('a new workbook requires a business batch code before any mutation', async () => {
  const book = fixture(); for (const row of book[equipmentSheet]) delete row.batchCode;
  const app = setup(book); await app.inspect();
  assert.match(JSON.stringify(app.render()), /batchCode: bổ sung mã bắt buộc/);
  assert.equal(app.refs.customers.length, 0);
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

test('a new customer requires a representative before organization writes', async () => {
  const book = fixture();
  for (const row of book[customerSheet]) { delete row.customerAdminName; delete row.customerAdminEmail; }
  const app = setup(book);
  await app.inspect();
  assert.match(JSON.stringify(app.render()), /customerAdminEmail/);
  assert.ok(app.calls.filter(c => c.area === 'org').every(c => c.path === '/lookups/batch'));
});
