import assert from 'node:assert/strict';
import test from 'node:test';
import { webTab } from './helpers/web-tab.mjs';

const tab = webTab(async () => { throw new Error('Unexpected network request'); });
const { equipmentCatalogueTarget } = tab.load('routes/equipment-catalogue-redirect.ts');
const target = (search = '', id) => new URL(equipmentCatalogueTarget(search, id), 'http://local');

test('retired catalogue URLs open the central catalogue with the same view and filters', () => {
  for (const view of ['manufacturers', 'categories', 'models']) {
    const url = target(`?view=${view}&q=CAT-1&page=2`);
    assert.equal(url.pathname, '/app/service-catalogue');
    assert.equal(url.searchParams.get('view'), view);
    assert.equal(url.searchParams.get('q'), 'CAT-1');
    assert.equal(url.searchParams.get('page'), '2');
  }
  assert.equal(target().searchParams.get('view'), 'models');
  assert.equal(target('?view=unknown').searchParams.get('view'), 'models');
  for (const [key, label] of [['manufacturerId', 'manufacturerName'], ['categoryId', 'categoryName']]) {
    const url = target(`?${key}=catalog-id&filterName=Selected`);
    assert.equal(url.searchParams.get(key), 'catalog-id');
    assert.equal(url.searchParams.get(label), 'Selected');
  }
});

test('old model detail links open the current model warranty/package view', () => {
  const url = target('?view=categories&modelId=wrong', 'model-id');
  assert.equal(url.pathname, '/app/service-catalogue');
  assert.equal(url.searchParams.get('view'), 'models');
  assert.equal(url.searchParams.get('modelId'), 'model-id');
  assert.equal(target('?redirect=https://external.test').searchParams.has('redirect'), false);
});

test('staff navigation has one catalogue entry and no retired model directory', () => {
  const { navigationFor } = tab.load('features/workspace/role-workspace.ts');
  for (const role of ['TENANT_ADMIN', 'SERVICE_MANAGER']) {
    const navigation = navigationFor([role]);
    assert.equal(navigation.filter(item => item.path === '/app/service-catalogue').length, 1);
    assert.equal(navigation.some(item => item.path.startsWith('/app/equipment-models')), false);
  }
});
