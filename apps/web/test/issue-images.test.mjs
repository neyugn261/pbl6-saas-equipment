import assert from 'node:assert/strict'
import test from 'node:test'
import { hooks, nodes, webTab } from './helpers/web-tab.mjs'

test('issue images preview selected files and release URLs on replacement and close', () => {
  const host = hooks(), released = []
  const { IssueImages } = webTab().load('routes/SiteIssues.tsx', {
    './use-support-request': {},
    '../features/workspace/LocationTreeView': {},
    './room-paths': webTab().load('routes/room-paths.ts'),
    './issue-states': webTab().load('routes/issue-states.ts'),
    react: host.react, 'react/jsx-runtime': host.jsx, './site-issues.css': {},
    '../components/PageTitle': {}, '../components/Badges': {},
    '../features/workspace/ServiceDetailUI': {}, './registration-shared': {},
    'react-router-dom': {}, '../api/client': {}, '../auth/session': {}, './registration-data': {},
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
