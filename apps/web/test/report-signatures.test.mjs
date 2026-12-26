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
