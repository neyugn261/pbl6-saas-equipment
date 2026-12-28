import assert from 'node:assert/strict'
import test from 'node:test'
import { hooks, nodes, settle, webTab } from './helpers/web-tab.mjs'

async function setup(assignment, occupied = false, replace = false) {
  const tab = webTab(), host = hooks(), invites = [], writes = []
  const sites = ['HCM', 'DN', 'HN'].map((id, i) => ({
    id, code: 'AP-' + id, name: id, status: i === 2 ? 'INACTIVE' : 'ACTIVE',
  }))
  const api = {
    async organization(path, options) {
      if (options) { writes.push({path, options}); return }
      assert.ok(!path.includes('/HN/'))
      return { status: 'ACTIVE', manager: occupied || path.includes('/DN/') ? { userId: 'taken', revision: 7 } : null }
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
    '../components/Badges': { StatusBadge: 'badge' },
    './administration-ui': { AdminDialog: 'dialog', Field: 'input' },
    '../api/client': { ApiError: tab.client.ApiError, api },
    './registration-data': { errorText: e => e.message },
  }, { FormData: class { constructor(form) { return form.fields } } })
  const render = () => host.render(ManagerInviteDialog, { sites, initial: replace ? 'HCM' : undefined,
    personnel: replace ? [{id:'taken', fullName:'Old manager', email:'old@example.test'}] : undefined, close() {}, changed() {} })
  render()
  await settle()
  const submit = () => nodes(render(), n => n.type === 'form')[0].props.onSubmit({
    preventDefault() {}, currentTarget: { fields: new Map(Object.entries({
      replace: 'yes', fullName: '  An ', email: ' AN@example.test ', phone: ' 0900000001 ', customerSiteId: 'HCM',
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
  assert.match(JSON.stringify(render()), /Không có chi nhánh đang hoạt động còn trống/)
  assert.equal(nodes(render(), n => n.type === 'option').length, 0)
  assert.equal(nodes(render(), n => n.props.type === 'submit').length, 0)
})

test('personnel shows the current manager and preserves the assignment version on retry', async () => {
  const {render, submit, invites, writes} = await setup('PENDING', true, true)
  assert.match(JSON.stringify(render()), /old@example.test/)
  assert.equal(nodes(render(), n => n.props.name === 'replace')[0].props.required, true)
  await submit()
  await submit()
  assert.equal(invites.length, 1)
  for (const body of [invites[0], writes[0].options.body]) {
    assert.equal(body.expectedUserId, 'taken')
    assert.equal(body.revision, 7)
  }
})

test('site detail offers assignment only for vacancies and replacement in manager controls', () => {
  const host = hooks()
  const person = {id:'m',status:'ACTIVE',fullName:'Minh',email:'minh@example.test'}
  let occupied = false
  const {SiteAccounts} = webTab().load('routes/SiteAccounts.tsx', {
    'lucide-react': {UserPlus:'icon',UserCog:'icon'}, react:host.react,'react/jsx-runtime':host.jsx,
    './site-issues.css':{}, '../components/Badges':{StatusBadge:'badge'},
    './administration-ui':{AdminDialog:'dialog',AccountIdentity:'identity'},
    '../api/client':{}, './registration-data':{useDirectory:area=>({value:area==='identity'
      ? (occupied ? [person] : []) : {manager:occupied ? {userId:'m',revision:1} : null}})},
  })
  const render = () => host.render(SiteAccounts,{site:{id:'a',name:'DN',status:'ACTIVE'},detail:true})
  assert.match(JSON.stringify(render()), /Gán quản lý/)
  occupied = true
  const tree = render()
  assert.doesNotMatch(JSON.stringify(tree), /Gán quản lý/)
  nodes(tree,n=>n.type==='button')[0].props.onClick()
  const popup = render()
  assert.equal(nodes(popup,n=>n.props.className==='personnel-action').length,2)
  assert.doesNotMatch(JSON.stringify(popup), /Thu hồi phân công|để trống vị trí/)
  assert.match(JSON.stringify(popup), /Khóa tài khoản/)
  nodes(popup,n=>n.props.children==='Mời và thay quản lý')[0].props.onClick()
  const invite = nodes(render(),n=>n.type?.name==='ManagerInviteDialog')[0]
  assert.equal(invite.props.initial,'a')
  assert.equal(invite.props.personnel[0].id,'m')
  invite.props.changed()
  assert.equal(nodes(render(),n=>n.type?.name==='ManagerInviteDialog').length,1)
})
