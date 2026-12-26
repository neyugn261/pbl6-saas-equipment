import assert from 'node:assert/strict'
import test from 'node:test'
import { hooks, nodes, settle, webTab } from './helpers/web-tab.mjs'

async function setup(assignment, occupied = false) {
  const tab = webTab(), host = hooks(), invites = [], writes = []
  const sites = ['HCM', 'DN', 'HN'].map((id, i) => ({
    id, code: 'AP-' + id, name: id, status: i === 2 ? 'INACTIVE' : 'ACTIVE',
  }))
  const api = {
    async organization(path, options) {
      if (options) { writes.push({path, options}); return }
      assert.ok(!path.includes('/HN/'))
      return { status: 'ACTIVE', manager: occupied || path.includes('/DN/') ? { userId: 'taken' } : null }
    },
    async identity(path, {body}) {
      assert.equal(path, '/site-managers')
      invites.push(body)
      if (!assignment) throw new tab.client.ApiError(400, 'VALIDATION_FAILED', 'invalid', ['email must be an email'])
      return { id: 'new-user', assignment }
    },
  }
  const { ManagerInviteDialog } = tab.load('routes/SiteAccounts.tsx', {
    'lucide-react': { UserPlus: 'icon', UserCog: 'icon' },
    react: host.react, 'react/jsx-runtime': host.jsx, './site-issues.css': {},
    './administration-ui': { AdminDialog: 'dialog', Field: 'input' },
    '../api/client': { ApiError: tab.client.ApiError, api },
    './registration-data': { errorText: e => e.message },
  }, { FormData: class { constructor(form) { return form.fields } } })
  const render = () => host.render(ManagerInviteDialog, { sites, close() {}, changed() {} })
  render()
  await settle()
  const submit = () => nodes(render(), n => n.type === 'form')[0].props.onSubmit({
    preventDefault() {}, currentTarget: { fields: new Map(Object.entries({
      fullName: '  An ', email: ' AN@example.test ', phone: ' 0900000001 ', customerSiteId: 'HCM',
    })) },
  })
  return { render, submit, invites, writes }
}

test('invite only offers vacant active sites, sends no password and reuses request key on retry', async () => {
  const {render, submit, invites} = await setup()
  assert.deepEqual(nodes(render(), n => n.type === 'option').map(n => n.props.value), ['', 'HCM'])
  assert.equal(nodes(render(), n => n.props.type === 'password').length, 0)
  await submit()
  assert.equal(invites[0].customerSiteId, 'HCM')
  assert.equal(invites[0].email, 'an@example.test')
  assert.equal(invites[0].phone, '0900000001')
  assert.ok(!('temporaryPassword' in invites[0]))
  assert.match(JSON.stringify(render()), /Email nhận lời mời không hợp lệ/)
  await submit()
  assert.equal(invites[0].provisionKey, invites[1].provisionKey)
})

test('pending invitation retries only assignment at the chosen site', async () => {
  const {render, submit, invites, writes} = await setup('PENDING')
  await submit()
  assert.match(JSON.stringify(render()), /Thử gán lại/)
  await submit()
  assert.equal(invites.length, 1)
  assert.equal(writes[0].path, '/sites/HCM/manager')
  assert.equal(writes[0].options.method, 'PUT')
  assert.equal(writes[0].options.body.userId, 'new-user')
  assert.match(JSON.stringify(render()), /email kích hoạt/)
})

test('occupied sites do not offer a new invitation', async () => {
  const {render} = await setup('SYNCING', true)
  assert.match(JSON.stringify(render()), /Không có cơ sở/)
  assert.equal(nodes(render(), n => n.props.type === 'submit').length, 0)
})
