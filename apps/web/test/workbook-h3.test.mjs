import applianceModels from "../../../scripts/demo/appliance-catalogue.json" with { type: "json" };
import test from 'node:test';
import assert from 'node:assert/strict';
import demoCatalog from '../../../scripts/demo/seller-catalog.json' with { type: 'json' };
import { hooks, nodes, settle, webTab } from './helpers/web-tab.mjs';
const customerSheet = 'Khách hàng và cơ sở', equipmentSheet = 'Thiết bị bàn giao', termSheet = 'Điều khoản dịch vụ';
const fixture = () => ({
  [customerSheet]: ['c1', 'c2'].map((code, i) => ({ customerCode: code, customerName: `Customer ${i}`, siteCode: `s${i}`, siteName: `Site ${i}`, siteAddress: `Address ${i}`, contactCode: 'same-contact-code', contactName: `Contact ${i}` })),
  [equipmentSheet]: ['c1', 'c2'].map((code, i) => ({ batchCode: `LO-${i + 1}`, customerCode: code, siteCode: `s${i}`, manufacturerCode: 'MFG', categoryCode: 'CAT', modelCode: 'MODEL', assetCode: `A${i}`, serialNumber: `000${i}`, deliveryMethod: 'STORE', warrantyStatus: 'NO', maintenanceStatus: 'NO' })),
  [termSheet]: [],
});
const activeModel = { id: 'model', manufacturer: 'Test', name: 'Test model', category: 'Test type', manufacturerCode: 'MFG', categoryCode: 'CAT', modelCode: 'MODEL', status: 'ACTIVE' };
function setup(workbook, { loseContact = false, loseAsset = false, failAssetBeforeCommit = false, conflict = false, models = [activeModel], capabilities, existingAssets = [], waitForAssetResponse, assetChanges, catalogueResolutions } = {}) {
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
      if (path.endsWith('/sites')) {
        const customerId = path.split('/')[2], customerCode = refs.customers.find(row => row.id === customerId).code;
        if (refs.sites.some(site => site.code === body.code))
          throw new tab.client.ApiError(409, 'UNIQUE_VIOLATION', 'A record with the same unique value already exists');
        const row = { id, ...body, customerId, customerCode, status: 'ACTIVE' }; refs.sites.push(row); return row;
      }
      if (path.endsWith('/locations')) {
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
        return { rows: catalogueResolutions ?? [] };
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
          : { row: row.sourceRow, sheet: equipmentSheet, valid: true, classification: existingAssets.includes(row.assetCode) ? 'EXISTING' : 'NEW', registrationId: `r-${row.sourceRow}` }) });
      if (loseAsset && !lostAsset) { lostAsset = true; throw Error('Response lost after Asset commit'); }
      await waitForAssetResponse;
      return batches.get(key);
    },
  };
  const spreadsheet = tab.load('features/equipment/spreadsheet.ts');
  const component = tab.load('routes/MinhAssetUx.tsx', { './administration-ui': { AdminDialog: 'bulk-dialog' },
    react: h.react, 'react/jsx-runtime': h.jsx, 'react-router-dom': { Link: 'a', useParams: () => ({}) },
    '../api/client': { ...tab.client, api }, '../api/config': tab.config, '../auth/session': tab.session,
    './registration-shared': { DirectoryPicker: 'picker', DirectoryPagination: 'page-controls', SetupPage: 'setup-page' },
    './registration-data': { useDirectory: () => ({}), errorText: error => error.message },
    './minh-asset-ux.css': {}, '../display-names': tab.load('display-names.ts'),
    '../features/equipment/handover-file': tab.load('features/equipment/handover-file.ts', { '../../../../../scripts/demo/appliance-catalogue.json': applianceModels, '../../../../../scripts/demo/seller-catalog.json': demoCatalog }),
    '../features/equipment/spreadsheet': { ...spreadsheet, parseXlsxWorkbook: async () => currentWorkbook, downloadBlob: (blob, name) => downloads.push({ blob, name }) },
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

test('the sample imports its catalog, locations and warranties without any preloaded models', async () => {
  const app = setup(fixture(), { models: [], assetChanges: {
    catalogChanges: { manufacturers: [{ id: 'brand', code: 'MFG-SAMSUNG', name: 'Samsung' }],
      categories: [{ id: 'type', code: 'CAT-TIVI', name: 'Tivi' }], models: [{ id: 'model', code: 'UA55DU8000', name: 'Tivi Samsung' }], linkedModels: [] },
    createdWarranties: [{ id: 'warranty', equipmentId: 'machine', assetCode: 'DMX-TS-0001', serialNumber: '000000001001', startDate: '2026-11-10', endDate: '2028-11-10' }],
  } });
  await app.click('Tải mẫu CSV');
  const [file] = app.downloads;
  assert.equal(file.name, 'mau-ban-giao-50-thiet-bi.csv');
  const rows = await app.spreadsheet.parseCsvFile(file.blob);
  assert.equal(rows.length, 50);
  assert.equal(rows[0].serialNumber, '000000001001');
  assert.equal(rows[0].contactPhone, '0900000051');
  assert.equal(rows[0].warrantySource, 'FILE');
  assert.equal(rows[0].warrantyDurationMonths, '24');
  assert.equal(rows[1].maintenanceCount, '2');
  assert.equal(rows[0].sellerHandoverStatus, 'DELIVERED');
  assert.ok(rows.every(row => row.warrantyStatus === 'YES' && row.warrantyScope && row.warrantySource === 'FILE'));
  assert.equal(new Set(rows.map(row => row.categoryCode)).size, 3);
  assert.equal(new Set(rows.map(row => row.modelCode)).size, 4);
  const customers = Map.groupBy(rows, row => row.customerCode);
  assert.deepEqual([...customers.values()].map(group => group.length), [10, 10, 10, 10, 10]);
  assert.equal(new Set(rows.map(row => row.siteCode)).size, 5);
  await app.click('Tải XLSX · 50 máy');
  const xlsxXml = new TextDecoder().decode(await app.downloads[1].blob.arrayBuffer());
  for (const value of ['000002601000', applianceModels[0].modelCode, '0900000051']) assert.ok(xlsxXml.includes(`>${value}</t>`));
  assert.ok(xlsxXml.includes('>CATALOGUE</t>'));
  assert.ok(!xlsxXml.includes('Model và bảo hành'));
  await app.inspect({ name: file.name, size: file.blob.size, text: () => file.blob.text() });
  assert.match(JSON.stringify(app.render()), /Danh mục sẽ cập nhật khi xác nhận/);
  assert.equal(app.refs.customers.length, 0);
  const [pagination] = nodes(app.render(), n => n.type === 'page-controls');
  assert.equal(pagination.props.total, 50);
  assert.equal(nodes(app.render(), n => n.props.className === 'bulk-import__row').length, 20);
  pagination.props.onChange(2);
  assert.equal(nodes(app.render(), n => n.type === 'page-controls')[0].props.page, 2);
  await app.click('Xác nhận 50 dòng hợp lệ');
  assert.equal(app.refs.customers.length, 5);
  assert.equal(app.refs.sites.length, 5);
  const imported = app.calls.find(call => call.path === '/bulk-handovers').options.body.rows;
  assert.equal(imported.length, 50);
  assert.ok(imported.some(row => row.deliveryMethod === 'STORE'));
  assert.ok(imported.some(row => row.deliveryMethod === 'CUSTOMER_SITE'));
  assert.equal(imported[0].serviceCommitment.customerAdmin.email, 'demo-company-1@example.test');
  assert.ok(imported.every(row => row.modelWarrantyRevisionId === undefined && row.warranty.mode === 'CREATE'));
  assert.equal(imported[0].modelCatalog.modelCode, 'UA55DU8000');
  assert.equal(imported[0].warranty.endDate, '2028-11-09');
  assert.equal(imported[3].warranty.endDate, '2027-11-09');
  assert.equal(imported[0].serviceCommitment.warranty.snapshot.scope, demoCatalog[0].coverage);
  const room = app.refs.locations.find(location => location.id === imported[2].locationId);
  assert.equal(room.type, 'ROOM');
  assert.equal(app.refs.locations.find(location => location.id === room.parentId).type, 'AREA');
  assert.equal(app.refs.locations.length, 50);
  assert.equal(new Set(imported.map(row => row.locationId)).size, 25);
  assert.match(JSON.stringify(app.render()), /50 thiết bị mới/);
  assert.match(JSON.stringify(app.render()), /5 khách hàng mới/);
  for (const count of [/5 cơ sở mới/, /50 vị trí mới/, /5 liên hệ mới/, /1 hãng mới/, /1 loại mới/, /1 model mới/, /1 bảo hành mới/]) {
    assert.match(JSON.stringify(app.render()), count);
  }
  const [groups] = nodes(app.render(), node => typeof node.type === 'function' && node.type.name === 'ImportCreatedGroups');
  const links = nodes(groups.type(groups.props), node => node.type === 'a').map(node => node.props.to);
  assert.ok(links.includes('/app/equipment-models?view=manufacturers&q=MFG-SAMSUNG'));
  assert.ok(links.includes('/app/equipment-models/model'));
  assert.ok(links.includes('/app/equipment/machine'));
});

test('catalogue reception uses saved model warranty and selected package without copying manual terms', async () => {
  const book = fixture(); book['Model và bảo hành'] = [];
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
  assert.equal(nodes(app.render(), node => node.props['data-tone'] === 'valid')[0].props.children[0], 2);
  await app.click('Xác nhận 2 dòng hợp lệ');
  const submitted = app.calls.find(call => call.path === '/bulk-handovers').options.body.rows;
  assert.equal(submitted[0].warranty.endDate, '2028-12-09');
  assert.equal(submitted[0].serviceCommitment.batchCode, 'LO-1');
  assert.equal(submitted[0].serviceCommitment.maintenance.snapshot.packageBody, packageBody);
  assert.equal(submitted[0].serviceCommitment.maintenance.snapshot.price, '1200000');
  assert.equal(submitted[0].serviceCommitment.catalogueDeviceId, 'catalogue-0');
});

test('unknown catalogue models block reception before creating customer records', async () => {
  const book = fixture(); book['Model và bảo hành'] = [];
  const app = setup(book, { catalogueResolutions: [{ row: 2, valid: false, message: 'Serial chưa có trong danh mục' }, { row: 3, valid: false, message: 'Serial chưa có trong danh mục' }] });
  await app.inspect();
  assert.match(JSON.stringify(app.render()), /Serial chưa có trong danh mục/);
  assert.equal(nodes(app.render(), node => node.type === 'button' && String(node.props.children).startsWith('Xác nhận')).length, 0);
  assert.equal(app.refs.customers.length, 0);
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
  assert.match(output, /1 thiết bị mới/);
  assert.match(output, /2 dòng thiết bị trùng/);
  assert.match(output, /1 khách hàng mới/);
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
  assert.match(JSON.stringify(app.render()), /0," hợp lệ"/);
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
  const [issue] = nodes(app.render(), node => node.type === 'li' && node.props.children?.[0] === 'CONFLICT');
  const message = issue.props.children.join('');
  assert.match(message, /Mã cơ sở s1 đã được sử dụng trong doanh nghiệp/);
  assert.match(message, /dòng 3 · cột siteCode/);
  assert.equal(app.calls.find(call => call.path === '/bulk-handovers').options.body.rows.length, 1);
});

test('reports missing maintenance permission before confirming any rows', async () => {
  const app = setup(fixture(), { capabilities: { recordWarranty: true, recordMaintenance: false } });
  await app.inspect();
  assert.match(JSON.stringify(app.render()), /cần tài khoản Quản lý dịch vụ để ghi nhận quyết định bảo trì/);
  assert.equal(nodes(app.render(), node => node.type === 'button' && String(node.props.children).startsWith('Xác nhận')).length, 0);
  assert.equal(app.refs.customers.length, 0);
});

test('CSV rejects inconsistent administrators and invalid location hierarchies during preview', async () => {
  const book = fixture(), app = setup(book);
  const [customer] = book[customerSheet], [equipment] = book[equipmentSheet];
  const first = { ...customer, ...equipment, sellerHandoverStatus: 'DELIVERED', customerAdminName: 'Admin', customerAdminEmail: 'admin@example.test',
    locationCode: 'P1', locationPath: 'AREA|A|Khu A>ROOM|P1|Phòng 1' };
  const conflicting = { ...first, assetCode: 'A2', serialNumber: '0002', siteCode: 's2', siteName: 'Site 2',
    sellerHandoverStatus: '', customerAdminEmail: 'other@example.test', locationPath: 'AREA|A|Khu A>ROOM|A|Phòng 1', contactCode: '', contactName: '' };
  const csv = app.spreadsheet.makeCsv(Object.keys(first), [first, conflicting]);
  await app.inspect({ name: 'invalid.csv', size: csv.length, text: async () => csv });
  assert.match(JSON.stringify(app.render()), /cùng mã khách phải dùng một quản trị viên/);
  assert.match(JSON.stringify(app.render()), /vị trí cuối phải khớp locationCode/);
  assert.match(JSON.stringify(app.render()), /sellerHandoverStatus phải là DELIVERED hoặc PENDING/);
  assert.equal(app.refs.customers.length, 0);
});

test('workbook groups mismatched model codes and shows the current catalog codes without importing', async () => {
  const workbook = fixture();
  workbook[equipmentSheet].forEach(row => { row.manufacturerName = activeModel.manufacturer; });
  const app = setup(workbook, { models: [{ ...activeModel, manufacturerCode: 'ACTUAL-MFG', categoryCode: 'ACTUAL-CAT' }] });
  await app.inspect();
  const rendered = app.render();
  const [group] = nodes(rendered, n => n.props.className === 'bulk-import__catalog');
  assert.equal(nodes(group, n => n.type === 'li').length, 1);
  assert.match(JSON.stringify(group), /MFG \/ CAT \/ MODEL/);
  assert.match(JSON.stringify(group), /ACTUAL-MFG \/ ACTUAL-CAT \/ MODEL/);
  assert.match(JSON.stringify(group), /2," dòng · "/);
  const [counts] = nodes(rendered, n => n.props.className === 'bulk-import__counts');
  assert.match(JSON.stringify(counts), /0," hợp lệ"/);
  assert.match(JSON.stringify(counts), /2," cần sửa"/);
  assert.equal(nodes(rendered, n => n.type === 'button' && String(n.props.children).startsWith('Xác nhận')).length, 0);
  assert.ok(app.calls.every(call => call.path === '/lookups/batch'));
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

test('CSV resolves multiple customers without pickers and keeps imported warranty per serial', async () => {
  const book = fixture(), app = setup(book);
  const rows = book[equipmentSheet].map((row, index) => ({ ...book[customerSheet][index], ...row }));
  Object.assign(rows[0], { warrantyStatus: 'YES', policyCode: 'BH', policyVersion: '1',
    deliveryMethod: 'CUSTOMER_SITE', modelName: 'Tên model', displayName: 'Tên máy riêng',
    actualHandoverDate: '2026-11-01', installationDate: '2026-11-02', commissionedDate: '2026-11-03',
    warrantyDurationMonths: '12', warrantyScope: 'Lỗi, linh kiện' });
  const headers = [...new Set(rows.flatMap(Object.keys))];
  const csv = app.spreadsheet.makeCsv(headers, rows);
  await app.inspect({ name: 'after-sales.csv', size: csv.length, text: async () => csv });
  assert.equal(nodes(app.render(), n => n.type === 'picker').length, 0);
  await app.click('Xác nhận 2 dòng hợp lệ');
  const imported = app.calls.find(call => call.path === '/bulk-handovers').options.body.rows;
  assert.notEqual(imported[0].customerId, imported[1].customerId);
  assert.equal(imported[0].serialNumber, '0000');
  assert.equal(imported[0].displayName, 'Tên máy riêng');
  assert.equal(imported[0].installationDate, '2026-11-02');
  assert.equal(imported[0].commissionedDate, '2026-11-03');
  assert.equal(imported[0].warranty.endDate, '2027-10-31');
  assert.equal(imported[0].serviceCommitment.warranty.snapshot.scope, 'Lỗi, linh kiện');
  assert.equal(imported[1].warranty.mode, 'NONE');
});

test('CSV preserves individual warranty dates even when two machines share a policy code and version', async () => {
  const book = fixture(), app = setup(book);
  const rows = book[equipmentSheet].map((row, index) => ({ ...book[customerSheet][index], ...row,
    warrantySource: 'FILE', warrantyStatus: 'YES', policyCode: 'BH', policyVersion: '1',
    warrantyEffectiveDate: index === 0 ? '2026-11-01' : '2026-11-10', warrantyDurationMonths: '12' }));
  const csv = app.spreadsheet.makeCsv(Object.keys(rows[0]), rows);
  await app.inspect({ name: 'serial-warranties.csv', size: csv.length, text: async () => csv });
  await app.click('Xác nhận 2 dòng hợp lệ');
  const imported = app.calls.find(call => call.path === '/bulk-handovers').options.body.rows;
  assert.deepEqual(Array.from(imported, row => row.warranty.endDate), ['2027-10-31', '2027-11-09']);
});

test('CSV reports missing warranty source and seller status columns', async () => {
  const book = fixture(), app = setup(book);
  const row = { ...book[customerSheet][0], ...book[equipmentSheet][0] };
  delete row.warrantyStatus;
  const csv = app.spreadsheet.makeCsv(Object.keys(row), [row]);
  await app.upload({ name: 'mapping.csv', size: csv.length, text: async () => csv });
  assert.match(JSON.stringify(app.render()), /CSV cần cột warrantySource hoặc warrantyStatus/);
  assert.equal(app.calls.length, 0);
  const [check] = nodes(app.render(), n => n.type === 'button' && n.props.children === 'Kiểm tra danh sách');
  assert.equal(check.props.disabled, true);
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
  assert.match(JSON.stringify(app.render()), /2 khách hàng mới/);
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
  assert.match(JSON.stringify(app.render()), /CONFLICT/);
});

test('H3 blocks both rows with conflicting owners inside the workbook', async () => {
  const book = fixture(); book[equipmentSheet][1].assetCode = book[equipmentSheet][0].assetCode;
  const app = setup(book); await app.inspect();
  assert.match(JSON.stringify(app.render()), /CONFLICT/);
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


test('same model and source policy code can carry different warranty terms in two business lots', async () => {
  const book = fixture();
  for (const [index, row] of book[equipmentSheet].entries()) Object.assign(row, {
    batchCode: `LO-${index + 1}`, warrantyStatus: 'YES', policyCode: 'BH-SAME', policyVersion: '1', actualHandoverDate: '2026-11-01',
  });
  book[termSheet] = [12, 24].map((months, index) => ({ batchCode: `LO-${index + 1}`, modelCode: 'MODEL',
    policyCode: 'BH-SAME', policyVersion: '1', serviceType: 'WARRANTY', durationMonths: String(months), scope: `Lô ${index + 1}` }));
  const app = setup(book); await app.inspect(); await app.click('Xác nhận 2 dòng hợp lệ');
  const imported = app.calls.find(call => call.path === '/bulk-handovers').options.body.rows;
  assert.deepEqual(Array.from(imported, row => row.serviceCommitment.batchCode), ['LO-1', 'LO-2']);
  assert.deepEqual(Array.from(imported, row => row.serviceCommitment.warranty.snapshot.durationMonths), ['12', '24']);
  assert.deepEqual(Array.from(imported, row => row.warranty.endDate), ['2027-10-31', '2028-10-31']);
});

test('a new workbook requires a business batch code before any mutation', async () => {
  const book = fixture(); for (const row of book[equipmentSheet]) delete row.batchCode;
  const app = setup(book); await app.inspect();
  assert.match(JSON.stringify(app.render()), /batchCode: bổ sung mã bắt buộc/);
  assert.equal(app.refs.customers.length, 0);
  assert.equal(app.calls.filter(call => call.path === '/bulk-handovers').length, 0);
});
