import assert from 'node:assert/strict'
import test from 'node:test'
import { webTab, hooks, nodes, settle } from './helpers/web-tab.mjs'
import { detailUI, expand } from './helpers/service-detail.mjs'

const text = node => typeof node === 'string' || typeof node === 'number' ? String(node)
  : Array.isArray(node) ? node.map(text).join(' ') : text(node?.props?.children ?? '')
function editor(serviceLabels = {}, revisions = [], maintenance = true, modelStatus = 'ACTIVE', location = {}) {
  const sent = [], requests = [], host = hooks(), tab = webTab((url, init) => {
    const input = JSON.parse(init.body)
    requests.push({ url, method: init.method, input })
    if (url.endsWith('/reactivate') || url.endsWith('/retire')) {
      const [, id, action] = url.split('/').slice(-3)
      const source = revisions.find(row => row.id === id)
      const active = action === 'reactivate'
      return Promise.resolve(Response.json({ ...source, version: input.expectedVersion + 1, status: active ? 'PUBLISHED' : 'RETIRED', isDefault: active }))
    }
    sent.push(input.body)
    const active = input.activate || input.publish
    const saved = { id: 'revision', version: 1, revision: revisions.length + 1, status: active ? 'PUBLISHED' : 'DRAFT', isDefault: !!active, body: input.body }
    return Promise.resolve(Response.json(saved))
  })
  tab.session.useSession = () => ({ profile: { id: 'manager', tenantId: 'tenant', roles: ['SERVICE_MANAGER'] } })
  const mod = tab.load('routes/ModelPolicyPage.tsx', {
    './BatchPolicyPanel': { BatchPolicyPanel: 'batch-policy-panel' },
    '../features/workspace/service-detail-data': { serviceLabels },
    '../features/workspace/ServiceDetailUI': { ServiceCard: 'card', ServiceFacts: 'facts', ServiceHeader: 'detail-header', ServiceNotice: 'notice', ServiceSections: 'sections' },
    '../components/Badges': { StatusBadge: 'badge' },
    react: host.react, 'react/jsx-runtime': host.jsx,
    'react-router-dom': { useLocation: () => location, useParams: () => ({ id: 'model' }) },
    '../api/client': tab.client, '../auth/session': tab.session,
    './registration-data': { useDirectory: (_area, path) => path === '/equipment-models/model'
      ? { value: { id: 'model', name: 'Model', status: modelStatus, equipmentCount: 0 } } : { value: { items: revisions } }, errorText: String },
    './registration-shared': { LoadState: 'load' }, './live-administration.css': {}, './equipment-registration.css': {}, './model-policy.css': {},
  })
  const page = host.render(mod.ModelPolicyPage)
  const sections = nodes(page, node => node.type === 'sections')[0].props.items
  const content = sections.find(item => item.key === (maintenance ? 'maintenance' : 'warranty')).content
  const component = nodes(content, node => typeof node.type === 'function' && node.type.name === 'PolicyEditor')[0]
  const info = sections[0].content
  const header = nodes(page, node => node.type === 'detail-header')[0].props
  return { sent, requests, sections, header, render: () => host.render(component.type, component.props), renderInfo: () => host.render(info.type, info.props) }
}
const visibleText = node => text(node).replace(/\s+/g, ' ').trim()
const label = (tree, value) => nodes(tree, n => n.type === 'label' && visibleText(n).includes(value))[0]
const button = (tree, value) => nodes(tree, n => n.type === 'button' && visibleText(n) === value)[0]

test('model detail shows zero equipment in the read-only information tab', () => {
  const ui = editor()
  assert.deepEqual(Array.from(ui.sections, item => item.label), ['Thông tin', 'Bảo hành', 'Bảo trì'])
  const facts = nodes(ui.renderInfo(), node => node.type === 'facts')[0].props.items
  assert.equal(facts.find(item => item.label === 'Số thiết bị').value, 0)
  assert.ok(!facts.some(item => item.label === 'Nhóm thiết bị'))
  assert.equal(ui.renderInfo().props.actions, undefined)
  assert.equal(nodes(ui.renderInfo(), node => node.type === 'button' || node.type === 'form').length, 0)
})

test('detail header places a labeled back arrow immediately before the title', () => {
  const tab = webTab(() => {}), host = hooks()
  const { ServiceHeader } = detailUI(tab, host)
  const tree = expand(host.render(ServiceHeader, { back: '/app/service-catalogue?view=models', backLabel: 'Về danh sách model', title: 'Model' }))
  const [back, heading] = nodes(tree, node => node.props?.className === 'page-title-with-back')[0].props.children
  assert.equal(back.props.to, '/app/service-catalogue?view=models')
  assert.equal(back.props['aria-label'], 'Về danh sách model')
  assert.equal(heading.type, 'h1')
})

test('model detail links back to the originating registration or falls back to the catalog', () => {
  assert.equal(editor().header.back, '/app/service-catalogue?view=models')
  const id = 'a05a034d-c9c0-4a76-9b4a-2e8ae2d6ed9c'
  const { header } = editor({}, [], true, 'ACTIVE', { search: `?registrationId=${id}` })
  assert.equal(header.back, `/app/equipment-registrations/${id}`)
  assert.equal(header.backState.registrationStep, 2)
  assert.equal(editor({}, [], true, 'ACTIVE', { search: '?registrationId=invalid' }).header.back, '/app/service-catalogue?view=models')
})

test('inactive models keep policy review available and disable editing', () => {
  for (const maintenance of [true, false]) {
    const tree = editor({}, [], maintenance, 'INACTIVE').render()
    const form = nodes(tree, node => node.type === 'form')[0]
    assert.equal(nodes(form, node => node.type === 'fieldset')[0].props.disabled, true)
    assert.equal(button(tree, 'Lưu và sử dụng'), undefined)
    assert.ok(nodes(tree, node => node.props?.title === 'Model đang ngừng dùng').length)
  }
})

test('model policy selectors keep all versions and label active and retired policies', () => {
  const revisions = [
    { id: 'replaced', revision: 4, status: 'PUBLISHED', isDefault: false },
    { id: 'draft', revision: 3, status: 'DRAFT' },
    { id: 'retired', revision: 2, status: 'RETIRED' },
    { id: 'active', revision: 1, status: 'PUBLISHED', isDefault: true },
  ]
  for (const maintenance of [false, true]) {
    const tree = editor({ DRAFT: 'Bản nháp' }, revisions, maintenance).render()
    const select = nodes(label(tree, 'Phiên bản'), n => n.type === 'select')[0]
    const options = nodes(select, n => n.type === 'option')
    assert.deepEqual(options.map(n => [n.props.value, visibleText(n)]), [
      ['', 'Chọn phiên bản để xem'],
      ['replaced', 'Phiên bản 4'],
      ['draft', 'Phiên bản 3'],
      ['retired', 'Phiên bản 2 · Đã ngừng dùng'],
      ['active', 'Phiên bản 1 · Đang sử dụng'],
    ])
  }
})

test('applied maintenance terms distinguish finite years, warranty end and legacy unlimited', () => {
  const tab = webTab(() => { throw Error('No HTTP in a policy summary') }), host = hooks()
  const mod = tab.load('routes/ModelPolicyPanels.tsx', {
    '../features/workspace/service-request/AppliedRequestTerms': { AppliedRequestTerms: 'terms' },
    '../features/workspace/service-detail-data': { serviceLabels: {} },
    '../features/workspace/maintenance-term': tab.load('features/workspace/maintenance-term.ts'),
    react: host.react, 'react/jsx-runtime': host.jsx,
    '../api/client': tab.client, '../auth/session': tab.session,
    '../features/workspace/ServiceDetailUI': { ServiceCard: ({ children }) => children, ServiceFacts: ({ facts }) => null, ServiceNotice: ({ children }) => children },
    '../features/workspace/workspace-data': { formatDate: (d) => d || '—' },
    './registration-data': {}, './registration-shared': {}, './policy-summary.css': {},
  })
  const tree = host.render(mod.MaintenancePolicyDetails, { record: { name: 'Annual', policyVersionId: 'policy',
    termMode: 'WARRANTY_END', endDate: '2027-07-30', hasNextOccurrence: false, checklist: [] } })
  assert.match(text(tree), /Hết cùng với bảo hành/)
  assert.match(text(tree), /2027-07-30/)
  assert.match(text(tree), /không có kỳ bảo trì mới/)
  const term = tab.load('features/workspace/maintenance-term.ts')
  assert.match(term.maintenanceTermLabel({ mode: 'YEARS', years: 3 }), /3 năm/)
  assert.match(term.maintenanceTermLabel(), /Vĩnh viễn/)
})


test('model policy history is read-only for managers and cannot submit a mutation', async () => {
  for (const maintenance of [false, true]) {
    const ui = editor({}, [], maintenance);
    const tree = ui.render();
    assert.equal(button(tree, 'Lưu và sử dụng'), undefined);
    assert.equal(button(tree, 'Thêm lịch bảo trì'), undefined);
    assert.equal(nodes(tree, n => n.type === 'fieldset')[0].props.disabled, true);
    nodes(tree, n => n.type === 'form')[0].props.onSubmit({ preventDefault() {} });
    await settle(); assert.equal(ui.requests.length, 0);
    const content = ui.sections.find(item => item.key === (maintenance ? 'maintenance' : 'warranty')).content;
    assert.equal(nodes(content, n => n.type === 'batch-policy-panel').length, 1);
  }
});
