import assert from 'node:assert/strict';
import test from 'node:test';
import { hooks, nodes, webTab } from './helpers/web-tab.mjs';

function renderCatalog(search) {
  const host = hooks();
  const tab = webTab(async () => { throw new Error('Unexpected network request'); });
  const calls = [];
  const params = new URLSearchParams(search);
  const row = { id: 'catalog-id', code: 'CAT-1', name: 'Danh mục mẫu', status: 'ACTIVE', categoryName: 'Máy bơm' };
  const { EquipmentModelsPage } = tab.load('routes/EquipmentDirectories.tsx', {
    react: host.react, 'react/jsx-runtime': host.jsx,
    'react-router-dom': { Link: 'a', useSearchParams: () => [params] },
    'lucide-react': { ArrowRight: 'arrow', Ban: 'ban', CircleCheck: 'check', Eye: 'eye', Plus: 'plus' },
    '../features/workspace/BranchManagement': {}, '../features/equipment/EquipmentDirectory': {},
    '../features/workspace/LocationTreeView': {}, '../features/workspace/TableToolbar': { default: 'toolbar', __esModule: true },
    '../features/workspace/CustomerOverview': {}, '../features/workspace/ServiceDetailUI': {},
    '../features/workspace/WorkspaceUI': {}, '../features/workspace/CustomerServicePanel': {},
    '../api/client': {}, '../auth/session': {}, '../components/Badges': { StatusBadge: 'badge' },
    './registration-shared': { SetupPage: 'page', DirectoryPagination: 'pagination' }, './administration-ui': {},
    './registration-data': { useDirectory: (_area, url) => {
      calls.push(url);
      return { value: url.startsWith('/equipment-catalog/') ? [row] : { items: [row], total: 1 } };
    } },
    './equipment-registration.css': {}, './customer-dossier.css': {},
  });
  const view = host.render(EquipmentModelsPage);
  const screen = host.render(view.type, view.props);
  const [navigation] = nodes(screen, node => typeof node.type === 'function' && node.type.name === 'CatalogNavigation');
  return { screen, calls, tabs: nodes(navigation.type(navigation.props), node => node.type === 'a') };
}

test('catalog lists manufacturers and categories and links to model results scoped to the selected ID', () => {
  for (const [view, filter] of [['manufacturers', 'manufacturerId'], ['categories', 'categoryId']]) {
    const result = renderCatalog(`view=${view}&q=CAT-1`);
    assert.deepEqual(result.calls, [`/equipment-catalog/${view}?q=CAT-1`]);
    assert.equal(result.tabs.filter(tab => tab.props['aria-current'] === 'page')[0].props.to, `/app/equipment-models?view=${view}`);
    assert.equal(result.tabs.length, 3);
    const [models] = nodes(result.screen, node => node.type === 'a');
    assert.equal(new URL(models.props.to, 'http://example.test').searchParams.get(filter), 'catalog-id');
  }
});

test('model directory passes the taxonomy filter and displays the model category', () => {
  const { screen, calls } = renderCatalog('view=models&categoryId=catalog-id&filterName=Máy+bơm');
  assert.deepEqual(calls, ['/equipment-models?page=1&pageSize=20&q=&categoryId=catalog-id']);
  assert.ok(nodes(screen, node => node.type === 'th').some(cell => cell.props.children === 'Loại thiết bị'));
  assert.ok(nodes(screen, node => node.type === 'td').some(cell => cell.props.children === 'Máy bơm'));
  assert.ok(nodes(screen, node => node.type === 'a').some(link => link.props.children === 'Bỏ lọc'));
});
