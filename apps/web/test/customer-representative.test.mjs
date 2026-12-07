import assert from 'node:assert/strict'
import test from 'node:test'
import { hooks, nodes, settle, webTab } from './helpers/web-tab.mjs'

function setup({ fromImport = true, admin, imported = true, primary = false, representatives = [] } = {}) {
  const h = hooks()
  const tab = webTab(() => { throw new Error('Unexpected fetch') })
  const calls = []
  const api = {
    identity: async (path, options) => {
      calls.push({ path, options })
      return { user: { id: 'invited-user', email: options.body.email } }
    },
    organization: async (path, options) => { calls.push({ path, options }) },
  }
  const directory = {
    '/customers/customer-a/representatives': { ready: false, customer: { name: 'Khách A', status: 'ACTIVE' }, representatives },
    '/seller-intake/customers/customer-a/representative': {
      imported, customerAdmin: admin ?? null,
    },
    '/customers/customer-a/contacts': [
      { id: 'another-contact', name: 'Người khác', email: 'other@example.test', phone: '0900000001' },
      { id: 'same-contact', name: 'Võ Giang', email: 'DEMO@EXAMPLE.TEST', phone: '0900000055', isPrimary: primary },
    ],
  }
  const { default: CustomerRepresentative } = tab.load('routes/CustomerRepresentative.tsx', {
    react: h.react,
    'react/jsx-runtime': h.jsx,
    'react-router-dom': { useParams: () => ({ id: 'customer-a' }), useSearchParams: () => [new URLSearchParams(fromImport ? 'source=import' : '')] },
    '../api/client': { api, ApiError: class extends Error {} },
    '../components/Badges': { StatusBadge: 'status-badge' },
    '../features/workspace/ServiceDetailUI': { ServiceCard: 'service-card', ServiceFacts: 'service-facts' },
    './administration-ui': { AccountIdentity: 'identity', Feedback: 'feedback', Field: 'input', Screen: 'screen', State: 'state' },
    './administration-form': { useMutation: () => ({ busy: false, run: task => task(), setMessage: () => {} }) },
    './registration-data': { useDirectory: (_area, path) => ({ value: directory[path], loading: false }) },
    './TenantProvisioning': { ActivationLink: 'activation-link' },
  })
  const route = h.render(CustomerRepresentative)
  return { render: () => h.render(route.type, route.props), calls }
}

test('notification shows the imported representative and sends an invitation without editable contact fields', async () => {
  const admin = { name: 'Võ Giang', email: 'demo@example.test' }
  const app = setup({ admin })
  const tree = app.render()
  assert.equal(nodes(tree, node => ['select', 'input', 'form'].includes(node.type)).length, 0)
  const facts = nodes(tree, node => node.type === 'service-facts')[0].props.items
  assert.equal(facts[0].value, admin.name)
  assert.equal(facts[1].value, admin.email)
  assert.equal(facts[2].value, '0900000055')

  nodes(tree, node => node.type === 'button' && node.props.children === 'Mời và gắn tài khoản')[0].props.onClick()
  await settle()
  assert.deepEqual(app.calls.map(call => call.path), ['/users/customer-representative', '/customers/customer-a/representatives'])
  assert.equal(app.calls[0].options.body.email, admin.email)
  assert.equal(app.calls[0].options.body.phone, '0900000055')
  assert.equal(app.calls[1].options.body.userId, 'invited-user')
})

test('missing imported representative does not offer a manual invite, while a legacy customer keeps the form', () => {
  for (const app of [setup(), setup({ imported: false }), setup({ fromImport: false })]) {
    const tree = app.render()
    assert.match(JSON.stringify(tree), /Hồ sơ nhập chưa có họ tên và email/)
    assert.equal(nodes(tree, node => ['button', 'select', 'form'].includes(node.type)).length, 0)
  }
  assert.equal(nodes(setup({ fromImport: false, imported: false }).render(), node => node.type === 'form').length, 1)
})

test('an imported customer with a pending invitation only offers to resend', () => {
  const admin = { name: 'Võ Giang', email: 'demo@example.test' }
  const app = setup({ admin, representatives: [{ id: 'invited-user', fullName: admin.name, email: admin.email, status: 'INVITED' }] })
  const buttons = nodes(app.render(), node => node.type === 'button')
  assert.deepEqual(buttons.map(button => button.props.children), ['Gửi lại lời mời'])
})

test('an older imported workbook shows its primary handover contact with a distinct label', () => {
  const tree = setup({ primary: true }).render();
  assert.match(JSON.stringify(tree), /Liên hệ bàn giao từ hồ sơ nhập/);
  assert.equal(nodes(tree, node => node.type === 'service-facts')[0].props.items[0].value, 'Võ Giang');
});
