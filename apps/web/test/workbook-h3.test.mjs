import test from 'node:test';
import assert from 'node:assert/strict';
import { hooks, nodes, settle, webTab } from './helpers/web-tab.mjs';
const customerSheet = 'Khách hàng và cơ sở', equipmentSheet = 'Thiết bị bàn giao', termSheet = 'Điều khoản dịch vụ';
const fixture = () => ({
  [customerSheet]: ['c1', 'c2'].map((code, i) => ({ customerCode: code, customerName: `Customer ${i}`, siteCode: `s${i}`, siteName: `Site ${i}`, siteAddress: `Address ${i}`, contactCode: 'same-contact-code', contactName: `Contact ${i}` })),
  [equipmentSheet]: ['c1', 'c2'].map((code, i) => ({ customerCode: code, siteCode: `s${i}`, manufacturerCode: 'MFG', categoryCode: 'CAT', modelCode: 'MODEL', assetCode: `A${i}`, serialNumber: `000${i}`, deliveryMethod: 'STORE', warrantyStatus: 'NO', maintenanceStatus: 'NO' })),
  [termSheet]: [],
});
function setup(workbook, { loseContact = false, loseAsset = false, failAssetBeforeCommit = false, conflict = false } = {}) {
  const h = hooks(), tab = webTab(async () => { throw Error('Unexpected fetch'); });
  const refs = { customers: [], sites: [], contacts: [], locations: [] }, calls = [], batches = new Map();
  let currentWorkbook = workbook, lostContact = false, lostAsset = false;
  const api = {
    organization: async (path, options) => {
      calls.push({ area: 'org', path, options });
      const body = options.body;
      if (path === '/lookups/batch') {
        assert.ok(Object.values(body).every(items => items.length > 0));
        return { ...refs };
      }
      const id = `org-${calls.length}`;
      if (path === '/customers') { const row = { id, ...body, status: 'ACTIVE' }; refs.customers.push(row); return row; }
      if (path.endsWith('/sites')) {
        const customerId = path.split('/')[2], customerCode = refs.customers.find(row => row.id === customerId).code;
        const row = { id, ...body, customerId, customerCode, status: 'ACTIVE' }; refs.sites.push(row); return row;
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
      if (path === '/seller-intake/resolve-codes') return { rows: options.body.rows.map(row => row.data), errors: [] };
      if (path.startsWith('/equipment-models')) return { total: 1, items: [{ id: 'model', manufacturerCode: 'MFG', categoryCode: 'CAT', modelCode: 'MODEL', status: 'ACTIVE' }] };
      calls.push({ area: 'asset', path, options });
      if (path.endsWith('/preview')) return { valid: !conflict, count: options.body.rows.length,
        rows: options.body.rows.map((row, index) => ({ row: row.sourceRow, sheet: equipmentSheet, valid: !conflict || index === 0, classification: conflict && index ? 'CONFLICT' : 'NEW', column: 'assetCode', message: 'Check owner', suggestion: 'Correct assetCode' })) };
      if (failAssetBeforeCommit && !lostAsset) { lostAsset = true; throw Error('Asset unavailable before commit'); }
      const key = options.headers['Idempotency-Key'];
      if (!batches.has(key)) batches.set(key, { id: key, status: conflict ? 'PARTIAL' : 'DRAFTS_CREATED',
        registrations: options.body.rows.filter((_, index) => !conflict || index === 0).map((row, index) => ({ id: `r-${index}`, equipmentId: row.assetCode, status: 'DRAFT' })),
        rows: options.body.rows.map((row, index) => ({ row: row.sourceRow, sheet: equipmentSheet, valid: !conflict || index === 0, classification: conflict && index ? 'CONFLICT' : 'NEW' })) });
      if (loseAsset && !lostAsset) { lostAsset = true; throw Error('Response lost after Asset commit'); }
      return batches.get(key);
    },
  };
  const spreadsheet = tab.load('features/equipment/spreadsheet.ts');
  const component = tab.load('routes/MinhAssetUx.tsx', { './SellerIntakePanel': { SellerAccountTasks: 'seller-account-tasks' },
    react: h.react, 'react/jsx-runtime': h.jsx, 'react-router-dom': { Link: 'a', useParams: () => ({}) },
    '../api/client': { ...tab.client, api }, '../api/config': tab.config, '../auth/session': tab.session,
    './registration-shared': { DirectoryPicker: 'picker', SetupPage: 'setup-page' },
    './registration-data': { useDirectory: () => ({}), errorText: error => error.message },
    './minh-asset-ux.css': {}, '../display-names': tab.load('display-names.ts'),
    '../features/equipment/spreadsheet': { ...spreadsheet, parseXlsxWorkbook: async () => currentWorkbook },
  }).BulkHandoverPage;
  const root = h.render(component), render = () => h.render(root.type, root.props);
  const click = async label => {
    const button = nodes(render(), n => n.type === 'button' && String(n.props.children).startsWith(label))[0];
    assert.ok(button, `Missing button ${label}: ${JSON.stringify(render())}`);
    assert.ok(!button.props.disabled);
    await button.props.onClick(); await settle();
  };
  const inspect = async () => {
    await nodes(render(), n => n.type === 'input' && n.props.type === 'file')[0].props.onChange({ target: { files: [{ name: 'book.xlsx', size: 100 }] } });
    await nodes(render(), n => n.type === 'form')[0].props.onSubmit({ preventDefault() {} });
    await settle();
  };
  return { refs, calls, batches, render, click, inspect, setWorkbook: value => { currentWorkbook = value; } };
}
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
