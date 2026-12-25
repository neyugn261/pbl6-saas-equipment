import assert from 'node:assert/strict'
import test from 'node:test'
import { hooks, nodes, webTab } from './helpers/web-tab.mjs'

function desk(role, fail = false) {
  const equipmentCalls=[]
  let created
  const h = hooks(), calls = []
  const {default: Dashboard} = webTab().load('features/workspace/CustomerDashboard.tsx', {
    react:h.react, 'react/jsx-runtime':h.jsx, 'react-router-dom':{Link:'a'},
    'lucide-react':{}, '../../components/PageTitle':{PageTitle:'title'},
    '../../routes/issue-states':webTab().load('routes/issue-states.ts'),
    '../../routes/SiteIssues':{reports:'/service-requests/issue-reports'},
    '../../routes/use-support-request':{useSupportRequest:cb=>{created=cb;return {}}},
    '../../components/Badges':{StatusBadge:'badge'},
    './customer-dashboard.css':{},
    './workspace-data':{useWorkspaceData(area,path,revision){
      if(!path) return {}
      equipmentCalls.push({area,path,revision})
      if(area==='organization') return {data:{name:'An Phúc'}}
      if(fail) return {error:'offline'}
      return {data:{displayName:'Máy bơm',assetCode:'NK26-003',customerSiteId:'site',locationDisplay:{name:'Tầng 1 › Phòng 101'}}}
    }},
    '../../routes/registration-data':{useDirectory(area,path,revision){
      if (!path) return {}
      calls.push({area,path,revision})
      if (fail && path.includes('issue-reports')) return {error:'offline'}
      if(path.startsWith('/service-requests?sort=-createdAt&')) return {value:{total:2,
        items:['REPAIR','MAINTENANCE'].map(type=>({id:type,equipmentId:'eq-'+type,type,status:'NEW',createdAt:'2026-12-25',requestNo:type}))}}
      assert.ok(!path.startsWith('/equipment?'), 'dashboard should not fetch equipment')
      const row = path.includes('handovers') ? {id:'ho',handoverNo:'H',snapshot:{name:'Máy bơm'}}
        : path.includes('issue-reports') ? {id:'i',reportCode:'I',displayStatus:'PENDING'}
        : {id:'sr',requestNo:'SR'}
      return {value:{items:[row],total:8}}
    }},
  })
  const render = () => h.render(Dashboard,{role})
  const links = () => nodes(render(),n=>n.type==='a').map(n=>n.props.to)
  const pick = i => nodes(render(),n=>n.props['aria-controls']==='cd-list')[i].props.onClick()
  return {render,calls,links,pick,equipmentCalls,send:()=>created()}
}

test('admin opens the correct issue, request, handover and equipment list',()=>{
  const {links,calls,pick,render} = desk('CUSTOMER_ADMIN')
  pick(1)
  const paths = links()
  assert.equal(nodes(render(),n=>n.props['aria-haspopup']==='dialog').length,1)
  assert.ok(!paths.includes('/portal/requests/new'))
  assert.match(calls[1].path,/displayStatus=PENDING&/)
  for(const path of ['/portal/issues?id=i','/portal/equipment']) assert.ok(paths.includes(path))
  nodes(render(),n=>n.props.children==='Sau')[0].props.onClick()
  render()
  assert.ok(calls.some(c=>c.path.includes('PENDING&page=2')))
  pick(2)
  assert.ok(links().includes('/portal/requests/sr'))
  assert.match(calls.at(-3).path,/AWAITING_INFO&page=1/)
  pick(4)
  assert.ok(links().includes('/portal/equipment-handovers/ho'))
})

test('manager starts with site verification and uses site equipment links',()=>{
  const {calls,links} = desk('CUSTOMER_SITE_MANAGER')
  const paths = links()
  assert.match(calls[0].path,/displayStatus=SITE_PENDING/)
  assert.ok(paths.includes('/portal/site-equipment'))
  assert.ok(paths.includes('/portal/members'))
  assert.ok(!paths.includes('/portal/requests/new'))
})

test('member reads only reports and uses the member device list',()=>{
  const {calls,links} = desk('CUSTOMER_USER')
  const paths = links()
  assert.ok(paths.includes('/portal/member/equipment'))
  assert.ok(paths.includes('/portal/issues?id=i'))
  assert.ok(!paths.includes('/portal/members') && !paths.includes('/portal/requests/new'))
  assert.equal(calls.length,4)
  assert.ok(calls.every(c=>c.path.startsWith('/service-requests/issue-reports?')))
})

test('failed report load offers retry without showing a false zero',()=>{
  const {calls,render,pick} = desk('CUSTOMER_ADMIN',true)
  pick(1)
  const tree=render()
  assert.equal(nodes(tree,n=>n.props.role==='alert').length,1)
  assert.equal(nodes(tree,n=>n.type==='strong' && n.props.children===0).length,0)
  nodes(tree,n=>n.props.children==='Thử lại')[0].props.onClick()
  render()
  assert.equal(calls.at(-1).revision,1)
})

test('admin sees both new request types on initial load and after sending from another queue',()=>{
  const {render,calls,links,pick,send}=desk('CUSTOMER_ADMIN')
  for(const type of ['REPAIR','MAINTENANCE']) assert.ok(links().includes('/portal/requests/'+type))
  assert.equal(nodes(render(),n=>n.type==='badge' && n.props.status==='NEW').length,2)
  pick(1)
  nodes(render(),n=>n.props.children==='Sau')[0].props.onClick()
  send()
  assert.ok(links().includes('/portal/requests/MAINTENANCE'))
  assert.ok(calls.some(c=>c.revision===1 && c.path==='/service-requests?sort=-createdAt&page=1&pageSize=5'))
})

test('customer guidance distinguishes maintenance from repair and follows status',()=>{
  const {customerRequestStep}=webTab().load('features/workspace/service-detail-data.ts')
  for(const status of ['NEW','REVIEWING']){
    assert.match(customerRequestStep(status,'REPAIR'),/bảo hành/)
    assert.match(customerRequestStep(status,'MAINTENANCE'),/bảo trì/)
    assert.doesNotMatch(customerRequestStep(status,'MAINTENANCE'),/bảo hành/)
  }
  assert.match(customerRequestStep('AWAITING_INFO','MAINTENANCE'),/Bổ sung/)
})

test('requests show equipment identity and current installation, keeping the link on lookup failure',()=>{
  for(const fail of [false,true]){
    const {render,equipmentCalls,links}=desk('CUSTOMER_ADMIN',fail)
    const rows=nodes(render(),n=>n.props.equipmentId)
    assert.equal(rows.length,2)
    const texts=rows.map(n=>nodes(n.type(n.props),el=>el.type==='small').map(el=>el.props.children).flat().join(''))
    assert.ok(texts.every(t=>fail ? t.includes('Chưa tải được') : t.includes('Máy bơm · NK26-003') && t.includes('An Phúc · Tầng 1 › Phòng 101')))
    assert.deepEqual(equipmentCalls.filter(c=>c.area==='assetM2').map(c=>c.path),['/equipment/eq-REPAIR','/equipment/eq-MAINTENANCE'])
    assert.ok(links().includes('/portal/requests/REPAIR'))
  }
})
