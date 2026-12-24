import assert from 'node:assert/strict'
import test from 'node:test'
import { hooks, nodes, webTab } from './helpers/web-tab.mjs'

test('site invitation omits password and explains rejected fields', async () => {
  const tab = webTab(), host = hooks(), calls = []
  const password = tab.load('auth/password.ts', {
    '../api/client': tab.client, '../api/config': tab.config, './session': tab.session,
  })
  const { SiteAccounts } = tab.load('routes/SiteAccounts.tsx', {
    react: host.react, 'react/jsx-runtime': host.jsx, './site-issues.css': {},
    '../auth/password': password,
    '../api/client': { ApiError: tab.client.ApiError, api: { identity: async (_, { body }) => {
      calls.push(body)
      throw new tab.client.ApiError(400, 'VALIDATION_FAILED', 'Request validation failed', ['email must be an email'])
    } } },
    './registration-data': { useDirectory: () => ({ value: [] }), errorText: e => e.message },
  }, { FormData: class { constructor(form) { return form.fields } } })
  const render = () => host.render(SiteAccounts, { site: { id: 'site-a', status: 'ACTIVE' } })
  const tree = render()
  nodes(tree, n => n.type === 'dialog')[0].props.ref.current = { showModal() {} }
  nodes(tree, n => n.props.className === 'site-action')[0].props.onClick()
  const submit = () => nodes(render(), n => n.type === 'form')[0].props.onSubmit({
    preventDefault() {}, currentTarget: { fields: new Map(Object.entries({
      name: '  An ', email: ' an@example.test ', phone: ' 0900000001 ',
    })) },
  })
  const message = () => nodes(render(), n => n.props.role === 'alert')[0].props.children
  assert.equal(nodes(render(), n => n.type === 'input' && n.props.type === 'password').length, 0)
  await submit()
  assert.ok(!('temporaryPassword' in calls[0]))
  assert.equal(calls[0].phone, '0900000001')
  assert.equal(calls[0].customerSiteId, 'site-a')
  assert.match(message(), /Email đăng nhập/)
})
