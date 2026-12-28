import test from 'node:test'
import assert from 'node:assert/strict'
import { hooks, nodes, settle, webTab } from './helpers/web-tab.mjs'

function setup() {
  const tab = webTab(() => { throw Error('Unexpected request') })
  const list = hooks(), image = hooks(), calls = [], revoked = []
  const { AttachmentsPanel } = tab.load('features/attachments/AttachmentsPanel.tsx', {
    react: { ...list.react, useState: (...args) => current.react.useState(...args), useEffect: (...args) => current.react.useEffect(...args) },
    'react/jsx-runtime': list.jsx,
    '../../auth/session': tab.session,
    '../../api/client': { api: { workorders: async (path, options) => {
      calls.push([path, options])
      if (path.endsWith('/preview')) return new Blob(['sample'], {type:'image/png'})
      return { items: [{id:'signed', fileName:'capture.png'}, {id:'other',fileName:'signature-decoy.png'}], total:2 }
    } } },
  }, {URL:{createObjectURL:()=> 'blob:preview',revokeObjectURL:url=>revoked.push(url)}})
  let current = list
  const render = () => {
    current = list
    return list.render(AttachmentsPanel, {
      kind:'WORK_ORDER', workOrderId:'wo',
      signatures:[{id:'signed',label:'Chữ ký nghiệm thu',signer:'Đại diện',date:''}],
    })
  }
  const preview = (tree) => {
    current = image
    const node = nodes(tree, n => n.props.signature)[0]
    return image.render(node.type,node.props)
  }
  return {tab,render,preview,calls,revoked,image}
}

test('signature preview uses the linked id regardless of file names and releases the blob on close',async()=>{
  const t=setup()
  t.render()
  await settle()
  const tree=t.render()
  t.preview(tree)
  await settle()
  const figure=t.preview(tree)
  assert.equal(nodes(figure,n=>n.type==='img')[0].props.src,'blob:preview')
  assert.equal(nodes(figure,n=>n.type==='img')[0].props.alt,'Chữ ký nghiệm thu')
  assert.deepEqual(t.calls.map(([path])=>path),['/work-orders/wo/attachments?page=1&pageSize=20','/attachments/signed/preview'])
  assert.equal(t.calls[1][1].responseType,'blob')
  assert.equal(nodes(tree,n=>n.type==='li').length,1)
  t.image.unmount()
  assert.deepEqual(t.revoked,['blob:preview'])
})

test('late preview bytes from an earlier login are ignored',async()=>{
  const t=setup()
  const tree=t.render()
  t.preview(tree)
  t.tab.changeSession()
  await settle()
  assert.equal(nodes(t.preview(tree),n=>n.type==='img').length,0)
})
function files(role, props) {
  const h = hooks(), tab = webTab(), calls = []
  const { AttachmentsPanel } = tab.load('features/attachments/AttachmentsPanel.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx,
    '../../auth/session': { getSessionGeneration: () => 1, useSession: () => ({ profile: { id:'me', roles: [role] } }) },
    '../../api/client': { api: { workorders: async (path, options) => {
      calls.push([path, options])
      if (path.endsWith('/download')) return { downloadUrl:'https://media.test/photo', expiresAt:'2099-01-01T01:00:00Z' }
      return { items: [{id:'photo',fileName:'photo.png',mimeType:'image/png',visibility:'INTERNAL',sizeBytes:12}], total:1 }
    } } },
  }, { URL })
  return { calls, render: () => h.render(AttachmentsPanel, props) }
}

test('manager can share or hide evidence but cannot upload field files', async () => {
  const s = files('SERVICE_MANAGER', {kind:'WORK_ORDER',workOrderId:'wo',canUpload:true})
  s.render()
  await settle()
  const tree = s.render()
  assert.equal(nodes(tree, n => n.type === 'input').length, 0)
  nodes(tree, n => n.props.children === 'Chia sẻ với khách hàng')[0].props.onClick()
  await settle()
  assert.equal(s.calls[1][1].method, 'PATCH')
  assert.equal(s.calls[1][1].body.visibility, 'CUSTOMER')
})

test('current technician can choose the audience and starts internal', () => {
  const s = files('TECHNICIAN', {kind:'WORK_ORDER',workOrderId:'wo',canUpload:true})
  const selected = () => nodes(s.render(), n => n.props['aria-pressed'] === true)[0].props.children
  assert.equal(selected(), 'Chỉ nội bộ')
  nodes(s.render(), n => n.props.children === 'Nội bộ và khách hàng')[0].props.onClick()
  assert.equal(selected(), 'Nội bộ và khách hàng')
  const readonly = files('TECHNICIAN', {kind:'WORK_ORDER',workOrderId:'wo',canUpload:false})
  assert.equal(nodes(readonly.render(), n => n.type === 'input').length, 0)
})

test('maintenance customer views the shared image via a scoped download ticket', async () => {
  const s = files('CUSTOMER_ADMIN', {kind:'MAINTENANCE_RESULT',taskId:'visit'})
  s.render()
  await settle()
  const tree = s.render()
  assert.equal(s.calls[0][0], '/maintenance-tasks/visit/shared-attachments?page=1&pageSize=20')
  assert.equal(nodes(tree, n => n.type === 'input').length, 0)
  nodes(tree, n => n.props.children === 'Xem ảnh')[0].props.onClick()
  await settle()
  assert.equal(s.calls[1][0], '/maintenance-tasks/visit/shared-attachments/photo/download')
  assert.equal(nodes(s.render(), n => n.type === 'img')[0].props.src, 'https://media.test/photo')
})
