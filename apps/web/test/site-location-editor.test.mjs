import assert from 'node:assert/strict'
import test from 'node:test'
import { hooks, nodes, webTab } from './helpers/web-tab.mjs'

test('portal edits imported locations only and requires a valid parent after changing type', async () => {
  const tab = webTab(), host = hooks(), editor = hooks(), calls = []
  let active = host
  const rows = [
    ['a', 'BUILDING', null], ['b', 'FLOOR', 'a'], ['c', 'AREA', 'b'], ['d', 'ROOM', 'c'],
  ].map(([id, type, parentId]) => ({ id, name: id, type, parentId, code: id, status: 'ACTIVE' }))
  const { SiteLocations } = tab.load('routes/SiteMembers.tsx', {
    './location-order': tab.load('routes/location-order.ts'),
    react: { useState: value => active.react.useState(value) }, 'react/jsx-runtime': host.jsx,
    './administration-ui': { AdminDialog: 'dialog', Field: 'input' },
    './administration-form': {
      useMutation: () => ({ run: fn => fn() }),
      values: () => ({ code: 'c', name: 'New', status: 'ACTIVE' })
    },
    'react-router-dom': {}, '../components/PageTitle': {}, './SiteIssues': {},
    '../features/workspace/service-detail-data': {},
    '../api/client': { api: { organization: async (path, args) => calls.push([path, args]) } },
    './registration-data': { useDirectory: () => ({ value: rows }) }
  })
  const render = () => host.render(SiteLocations, { siteId: 'site' })
  assert.doesNotMatch(JSON.stringify(render()), /Thêm vị trí/)
  nodes(render(), n => n.type === 'select')[0].props.onChange({ target: { value: 'c' } })
  const modal = nodes(render(), n => typeof n.type === 'function')[0]
  active = editor
  const edit = () => editor.render(modal.type, modal.props)
  const field = name => nodes(edit(), n => n.props.name === name)[0].props
  assert.equal(nodes(edit(), n => n.type === 'option' && n.props.value === 'ROOM')[0].props.disabled, true)
  field('type').onChange({ target: { value: 'FLOOR' } })
  assert.equal(nodes(edit(), n => n.type === 'button')[0].props.disabled, true)
  field('parentId').onChange({ target: { value: 'a' } })
  nodes(edit(), n => n.type === 'form')[0].props.onSubmit({ preventDefault() {} })
  assert.equal(calls[0][0], '/locations/c')
  assert.equal(calls[0][1].method, 'PATCH')
  assert.equal(calls[0][1].body.parentId, 'a')
})
