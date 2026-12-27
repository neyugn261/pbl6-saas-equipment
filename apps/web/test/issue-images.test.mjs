import assert from 'node:assert/strict'
import test from 'node:test'
import { hooks, nodes, webTab } from './helpers/web-tab.mjs'

test('only direct submissions need a request link in the success message', () => {
  const host = hooks()
  const { useSupportRequest } = webTab().load('routes/use-support-request.tsx', {
    react: { ...host.react, Suspense: 'suspense' }, 'react/jsx-runtime': host.jsx,
    'react-router-dom': { Link: 'a' }, './LazyRequestForm': { RequestForm: 'form' },
  })
  const render = () => host.render(() => useSupportRequest())
  for (const issue of [{ id: 'issue' }, null]) {
    render().open(issue)
    nodes(render().content, n => n.type === 'form')[0].props.popup.created('r1')
    const message = render().content
    assert.equal(message.props.role, 'status')
    assert.equal(nodes(message, n => n.props.to === '/portal/requests/r1').length, issue ? 0 : 1)
  }
})

test('issue images preview selected files and release URLs on replacement and close', () => {
  const host = hooks(), released = []
  const { IssueImages } = webTab().load('routes/SiteIssues.tsx', {
    './use-support-request': {},
    '../features/workspace/LocationTreeView': {},
    './room-paths': webTab().load('routes/room-paths.ts'),
    './issue-states': webTab().load('routes/issue-states.ts'),
    react: host.react, 'react/jsx-runtime': host.jsx, './site-issues.css': {},
    '../features/workspace/WorkspaceUI': {}, '../components/Badges': {},
    '../features/workspace/ServiceDetailUI': {}, './registration-shared': {},
    './administration-ui': {AdminDialog:'dialog'}, 'react-router-dom': {}, '../api/client': {}, '../auth/session': {}, './registration-data': {},
  }, { URL: { createObjectURL: file => file.name, revokeObjectURL: url => released.push(url) } })
  const render = () => host.render(IssueImages, { busy: false })
  const select = count => {
    const files = Array.from({ length: count }, (_, i) => ({ name: i + '.png', type: 'image/png', size: 100 }))
    let error
    nodes(render(), n => n.type === 'input')[0].props.onChange({ currentTarget: {
      files, setCustomValidity(message) { error = message },
    } })
    assert.equal(Boolean(error), count > 3)
    return nodes(render(), n => n.type === 'img').map(n => n.props.src)
  }
  assert.deepEqual(select(3), ['0.png', '1.png', '2.png'])
  assert.deepEqual(select(4), [])
  assert.equal(released.length, 3)
  assert.deepEqual(select(1), ['0.png'])
  host.unmount()
  assert.equal(released.length, 4)
})

test('issue page keeps its filtered list under the detail dialog and closes without a back button', () => {
  const host = hooks(), list = hooks(), detail = hooks(), paths = []
  const params = new URLSearchParams('siteId=a&displayStatus=ACTION_REQUIRED')
  const row = {id:'i', reportCode:'BL-1', title:'Máy lạnh', displayStatus:'PENDING', photos:[], createdAt:'2026-01-01'}
  const { IssueInbox } = webTab().load('routes/SiteIssues.tsx', {
    './use-support-request': {useSupportRequest: () => ({})},
    './room-paths': {}, './issue-states': webTab().load('routes/issue-states.ts'),
    react:host.react, 'react/jsx-runtime':host.jsx, './site-issues.css':{},
    '../features/workspace/WorkspaceUI':{PageHeading:'page-heading'}, '../components/Badges':{StatusBadge:'badge'},
    './registration-shared':{}, './administration-ui':{AdminDialog:'dialog'},
    'react-router-dom': {useSearchParams:()=>[params]}, '../api/client':{},
    '../auth/session':{useSession:()=>({profile:{roles:['CUSTOMER_ADMIN']}})},
    './registration-data':{useDirectory(area,path) {
      if (!path) return {}
      paths.push(path)
      return {value:path.endsWith('/i') ? row : {items:[row],total:1}}
    }},
  })
  const page = host.render(IssueInbox,{})
  assert.equal(nodes(page,n=>n.type==='page-heading')[0].props.title,'Báo lỗi nội bộ')
  assert.equal(nodes(page,n=>n.type==='dialog').length,0)
  const panel = nodes(page,n=>n.type?.name==='IssueList')[0]
  Object.assign(host.react,list.react)
  const render = () => list.render(panel.type,panel.props)
  assert.equal(nodes(render(),n=>n.props.value==='ACTION_REQUIRED').length,1)
  nodes(render(),n=>n.props.className==='issue-open')[0].props.onClick()
  const popup = nodes(render(),n=>n.type?.name==='IssueDetail')[0]
  Object.assign(host.react,detail.react)
  const view = detail.render(popup.type,popup.props)
  assert.equal(view.type,'dialog')
  assert.doesNotMatch(JSON.stringify(view),/← Danh sách|Phản hồi của quản lý cơ sở/)
  assert.doesNotMatch(JSON.stringify(view),/Ghi chú xác minh tại cơ sở/)
  view.props.close()
  Object.assign(host.react,list.react)
  assert.equal(nodes(render(),n=>n.type?.name==='IssueDetail').length,0)
  assert.match(paths.at(-1),/siteId=a&displayStatus=ACTION_REQUIRED/)
})
