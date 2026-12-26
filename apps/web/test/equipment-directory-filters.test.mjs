import test from 'node:test';
import assert from 'node:assert/strict';
import { hooks, nodes, settle, webTab } from './helpers/web-tab.mjs';
const renderedText = node => Array.isArray(node) ? node.map(renderedText).join('') : node && typeof node === 'object' ? renderedText(node.props?.children) : String(node ?? '');

function setup(props, portal = false, fail = false, role = 'CUSTOMER_ADMIN') {
  const tab = webTab(async () => { throw Error('Unexpected fetch'); }), h = hooks();
  let params = new URLSearchParams();
  const reads = [], exports = [], files = [];
  const models = [
    { id: 'm1', modelCode: 'TV-1', name: 'Tivi A', manufacturerId: 'a', manufacturer: 'Samsung', categoryId: 'tv', category: 'Tivi' },
    { id: 'm2', modelCode: 'FR-1', name: 'Tủ lạnh A', manufacturerId: 'a', manufacturer: 'Samsung', categoryId: 'fr', category: 'Tủ lạnh' },
    { id: 'm3', modelCode: 'FR-2', name: 'Tủ lạnh B', manufacturerId: 'b', manufacturer: 'Toshiba', categoryId: 'fr', category: 'Tủ lạnh' },
  ];
  const item = { pendingReceipt: true, id: 'device', assetCode: 'D1', serialNumber: '000001', model: models[0], batchCode: 'LOT-1',
    maintenanceChoice: { status: 'YES', packageCode: 'BT-TV-1', packageRevision: '2', frequencyValue: '3', frequencyUnit: 'MONTH' } };
  const result = { items: [item], total: 21, summary: { active: 14, inService: 2, outOfService: 7, inWarranty: 12, withoutInstallationDate: 3 } };
  const { default: Directory } = tab.load('features/equipment/EquipmentDirectory.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx, 'lucide-react': {},
    'react-router-dom': { useSearchParams: () => [params, value => { params = value; }] },
    '../../auth/session': { useSession: () => ({ profile: portal ? {userType:'CUSTOMER',customerId:'buyer',roles:[role]} : { userType: 'TENANT_STAFF', roles: ['SERVICE_MANAGER'] } }) },
    '../../api/client': { api: { assetM2: async (path, options) => {
      if (options?.method === 'POST') {
        exports.push({path, method: options.method});
        if (fail) throw Error('Thiết bị không còn chờ bàn giao');
        return {};
      }
      exports.push(path); return { ...result, total: 1 }; } } },
    '../../routes/registration-data': { useDirectory: (area, path) => {
      if (path) reads.push(path);
      return { value: path?.startsWith('/equipment/filter-options') ? { models } : area === 'assetM2' ? path.includes('locationId=room-2') ? { ...result, total: 1, summary: { ...result.summary, active: 1 } } : result : [], loading: false };
    } },
    './EquipmentAdvancedFilters': { default: 'advanced' }, './EquipmentBatchUpdatePanel': { default: 'batch-panel' },
    '../../routes/SiteIssues': {SiteEquipment:'site-equipment'}, './EquipmentGridRow': { default: 'row' }, './list-view': tab.load('features/equipment/list-view.ts'), './equipment-directory.css': {},
    './spreadsheet': { makeCsv: (columns, rows) => { files.push({ columns, rows }); return 'csv'; }, downloadBlob() {} },
  }, { Error, window: { requestAnimationFrame: () => 1, cancelAnimationFrame() {} } });
  const render = () => h.render(Directory, props);
  const field = (tree, label) => nodes(tree, node => node.props['aria-label'] === label)[0];
  const change = (tree, label, value) => field(tree, label).props.onChange({ target: { value } });
  return { render, reads, exports, files, field, change, params: () => params };
}

test('equipment filters cascade manufacturer/category/model, apply together, survive pagination and constrain the exported snapshot', async () => {
  const f = setup();
  let tree = f.render();
  f.change(tree, 'Lọc theo hãng', 'a'); tree = f.render();
  assert.equal(nodes(f.field(tree, 'Lọc theo model'), n => n.type === 'option').length, 3);
  f.change(tree, 'Lọc theo loại', 'tv'); tree = f.render();
  assert.equal(nodes(f.field(tree, 'Lọc theo model'), n => n.type === 'option').length, 2);
  f.change(tree, 'Lọc theo model', 'm1'); tree = f.render();
  f.change(tree, 'Lọc theo mã lô', ' lot-1 '); tree = f.render();
  assert.equal(f.params().has('modelId'), false);
  nodes(tree, n => n.type === 'form')[0].props.onSubmit({ preventDefault() {} }); tree = f.render();
  for (const [key, value] of Object.entries({ batchCode: 'LOT-1', manufacturerId: 'a', categoryId: 'tv', modelId: 'm1' })) {
    assert.equal(f.params().get(key), value);
    assert.equal(new URL(f.reads.filter(path => path.startsWith('/equipment?')).at(-1), 'http://local').searchParams.get(key), value);
  }
  nodes(tree, n => n.type === 'button' && n.props.children === 'Sau')[0].props.onClick(); tree = f.render();
  assert.equal(f.params().get('modelId'), 'm1');
  assert.equal(f.params().get('page'), '2');
  nodes(tree, n => n.type === 'button' && n.props.children === 'Xuất tất cả đã lọc · CSV')[0].props.onClick(); await settle();
  const exported = new URL(f.exports[0], 'http://local').searchParams;
  assert.equal(exported.get('modelId'), 'm1'); assert.equal(exported.get('batchCode'), 'LOT-1');
  assert.equal(f.files[0].rows[0].maintenancePackageRevision, '2');
  assert.ok(f.files[0].columns.includes('batchCode')); assert.ok(f.files[0].columns.includes('maintenancePackageCode'));
  f.change(tree, 'Lọc theo hãng', 'b'); tree = f.render();
  assert.equal(f.field(tree, 'Lọc theo loại').props.value, '');
  assert.equal(f.field(tree, 'Lọc theo model').props.value, '');
  nodes(tree, n => n.props.className === 'equipment-reset-button')[0].props.onClick(); f.render();
  assert.equal(f.params().toString(), '');
});

test('rows display imported lot and selected package, while missing legacy data does not start a new per-device registration', () => {
  const tab = webTab(async () => {}), h = hooks();
  const { default: Row } = tab.load('features/equipment/EquipmentGridRow.tsx', {
    'react/jsx-runtime': h.jsx, 'react-router-dom': { Link: 'a' }, 'lucide-react': { Eye: 'eye', FilePenLine: 'pen' },
    '../../components/Badges': { StatusBadge: 'badge' }, '../workspace/service-detail-data': tab.load('features/workspace/service-detail-data.ts'),
  });
  const base = { portal: false, canManage: true, columns: ['batch', 'maintenance'], operationalLabels: {} };
  const row = Row({ ...base, item: { id: 'device', assetCode: 'D1', batchCode: 'LOT-1',
    maintenanceChoice: { status: 'YES', packageCode: 'BT-01', packageRevision: '1', frequencyValue: '3', frequencyUnit: 'MONTH' } } });
  assert.match(renderedText(row), /LOT-1/); assert.match(renderedText(row), /BT-01/); assert.match(renderedText(row), /Mỗi 3 tháng một lần/);
  const missing = Row({ ...base, item: { id: 'legacy', assetCode: 'OLD' } });
  assert.match(JSON.stringify(missing), /Chưa ghi nhận lô/);
  assert.equal(nodes(missing, n => n.props.to?.includes('equipment-registrations/new')).length, 0);
  const noPackage = Row({ ...base, item: { id: 'none', assetCode: 'NO', maintenanceChoice: { status: 'NO' } } });
  assert.match(JSON.stringify(noPackage), /Không chọn gói/);
  const manager = { ...base, portal: true, siteManager: true, canManage: false };
  const device = { id: 'd', assetCode: 'D', status: 'ACTIVE' };
  const actions = [];
  const buttons = item => nodes(Row({ ...manager, item, onSiteAction: action => actions.push(action) }),
    n => n.type === 'button' && /Đổi vị trí|Báo lỗi/.test(n.props['aria-label']));
  const group = nodes(Row({ ...manager, item: device, onSiteAction() {} }),
    n => n.props.className === 'equipment-site-actions')[0];
  assert.deepEqual(nodes(group, n => n.props.className === 'row-icon-action').map(n => n.props.title),
    ['Xem chi tiết', 'Đổi vị trí', 'Báo lỗi']);
  buttons(device).forEach(button => button.props.onClick());
  assert.deepEqual(actions, ['move', 'report']);
  assert.equal(buttons({ ...device, status: 'RETIRED' }).length, 0);
});

test('customer tree selection updates the embedded equipment filters and pagination without changing route filters', () => {
  const controlled = { params: new URLSearchParams('page=4&siteId=old-site&locationId=old-room'), onChange(next) { this.params = next; } };
  // The production callback is a React setter, not a method relying on its receiver.
  controlled.onChange = next => { controlled.params = next; };
  const f = setup({ customer: { id: 'customer-1', name: 'Customer' }, embeddedView: controlled });
  f.render();
  controlled.params = new URLSearchParams('siteId=site-2&locationId=room-2');
  let tree = f.render();
  const query = () => new URL(f.reads.filter(path => path.startsWith('/equipment?')).at(-1), 'http://local').searchParams;
  assert.equal(query().get('customerId'), 'customer-1');
  assert.equal(query().get('siteId'), 'site-2');
  assert.equal(query().get('locationId'), 'room-2');
  assert.equal(query().get('page'), '1');
  nodes(tree, n => n.type === 'button' && n.props.children === 'Sau')[0].props.onClick();
  f.render();
  assert.equal(controlled.params.get('page'), '2');
  assert.equal(controlled.params.get('locationId'), 'room-2');
  assert.equal(f.params().toString(), '');
});


test('customer equipment summaries show filtered totals and update when a tree location is selected', () => {
  const controlled = { params: new URLSearchParams(), onChange(next) { controlled.params = next; } };
  const f = setup({ customer: { id: 'customer-1', name: 'Customer' }, embeddedView: controlled });
  const totals = tree => nodes(nodes(tree, n => n.props['aria-label'] === 'Tổng quan kết quả đã lọc')[0], n => n.type === 'strong').map(n => n.props.children);
  assert.deepEqual(totals(f.render()), ['21', '14', '2', '7', '12', '3']);
  controlled.params = new URLSearchParams('siteId=site-2&locationId=room-2');
  assert.deepEqual(totals(f.render()).slice(0, 2), ['1', '1']);
  const query = new URL(f.reads.filter(path => path.startsWith('/equipment?')).at(-1), 'http://local').searchParams;
  assert.equal(query.get('customerId'), 'customer-1');
  assert.equal(query.get('locationId'), 'room-2');
});

test('members cannot open the receipt dialog', () => {
  const f = setup({}, true, false, 'CUSTOMER_USER');
  assert.equal(nodes(f.render(), n => n.props.receipt || n.type === 'dialog').length, 0);
});

for (const role of ['CUSTOMER_ADMIN', 'CUSTOMER_SITE_MANAGER'])
test(role + ' previews a single machine, allows closing and submits receipt only once', async () => {
  const f = setup({}, true, false, role);
  const open = () => nodes(f.render(), n => n.props.receipt)[0].props.receipt.props.onClick();
  const dialog = () => nodes(f.render(), n => n.type === 'dialog')[0];
  open();
  const preview = dialog();
  assert.match(renderedText(preview), /LOT-1/);
  assert.match(renderedText(preview), /000001/);
  preview.props.onClose();
  assert.equal(dialog(), undefined);
  assert.deepEqual(f.exports, []);
  open();
  const confirm = nodes(dialog(), n => n.props.children === 'Xác nhận đã nhận')[0];
  await Promise.all([confirm.props.onClick(), confirm.props.onClick()]);
  assert.deepEqual(f.exports, [{ path:'/equipment/device/confirm-receipt', method:'POST' }]);
  assert.equal(dialog(), undefined);
  assert.match(renderedText(f.render()), /Đã nhận thiết bị D1/);
});

test('failed confirmation leaves the dialog open and shows the API error', async () => {
  const f = setup({}, true, true);
  nodes(f.render(), n => n.props.receipt)[0].props.receipt.props.onClick();
  await nodes(f.render(), n => n.props.children === 'Xác nhận đã nhận')[0].props.onClick();
  const dialog = nodes(f.render(), n => n.type === 'dialog')[0];
  assert.match(renderedText(nodes(dialog, n => n.props.role === 'alert')[0]), /không còn chờ bàn giao/);
});
