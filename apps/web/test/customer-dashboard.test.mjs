import assert from 'node:assert/strict'
import test from 'node:test'
import { hooks, nodes, webTab } from './helpers/web-tab.mjs'

function desk(role, fail = false, siteId) {
  const equipmentCalls=[]
  let created
  const h = hooks(), calls = []
  const {default: Dashboard} = webTab().load('features/workspace/CustomerDashboard.tsx', {
    react:h.react, 'react/jsx-runtime':h.jsx, 'react-router-dom':{Link:'a',useLocation:()=>({pathname:'/portal'})},
    'lucide-react':{}, '../../components/PageTitle':{PageTitle:'title'},
    '../../routes/issue-states':webTab().load('routes/issue-states.ts'),
    '../../routes/SiteIssues':{reports:'/service-requests/issue-reports'},
    '../../routes/use-support-request':{useSupportRequest:cb=>{created=cb;return {}}},
    '../../components/Badges':{StatusBadge:'badge'},
    './customer-dashboard.css':{},
    './workspace-data':{requestStatuses:['NEW','REVIEWING','AWAITING_INFO','AWAITING_CUSTOMER_APPROVAL','ACCEPTED','PROCESSING','RESOLVED','CLOSED','REJECTED','COST_REJECTED','CANCELLED'],requestStatusLabels:{NEW:'Mới',REVIEWING:'Đang xem xét',AWAITING_INFO:'Chờ bổ sung',AWAITING_CUSTOMER_APPROVAL:'Chờ duyệt chi phí',ACCEPTED:'Đã tiếp nhận',PROCESSING:'Đang xử lý',RESOLVED:'Đã xử lý',CLOSED:'Đã đóng',REJECTED:'Đã từ chối',COST_REJECTED:'Từ chối dự toán',CANCELLED:'Đã hủy'},useWorkspaceData(area,path,revision){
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
      if(path.includes('status=AWAITING_INFO')) return {value:{total:2,
        items:['REPAIR','WARRANTY'].map(type=>({id:type,equipmentId:'eq-'+type,type,status:'AWAITING_INFO',createdAt:'2026-12-25',requestNo:type}))}}
      const row = path.includes('pendingReceipt=true') ? {id:'eq',assetCode:'M 01',displayName:'Máy bơm'}
        : path.includes('issue-reports') ? {id:'i',reportCode:'I',displayStatus:'PENDING'}
        : {id:'sr',requestNo:'SR'}
      return {value:{items:[row],total:8}}
    }},
  })
  const render = () => h.render(Dashboard,{role,siteId})
  const links = () => nodes(render(),n=>n.type==='a').map(n=>n.props.to)
  const pick = i => nodes(render(),n=>n.props['aria-controls']==='cd-list')[i].props.onClick()
  return {render,calls,links,pick,equipmentCalls,send:()=>created()}
}

test('admin and site desks keep equipment in quick access and open support from one button', () => {
  for (const [role, siteId] of [['CUSTOMER_ADMIN'], ['CUSTOMER_ADMIN', 'site-a'], ['CUSTOMER_SITE_MANAGER']]) {
    const { render } = desk(role, false, siteId)
    const tree = render()
    assert.doesNotMatch(JSON.stringify(tree), /Chọn thiết bị báo lỗi/)
    assert.equal(nodes(tree, n => n.props['aria-haspopup'] === 'dialog' && JSON.stringify(n.props.children).includes('Tạo yêu cầu hỗ trợ')).length, 1)
  }
})

test('admin opens the correct issue, request, pending receipt and equipment list',()=>{
  const {links,calls,pick,render} = desk('CUSTOMER_ADMIN')
  const paths = links()
  assert.ok(nodes(render(), n => n.props.children === 'Yêu cầu đã gửi').length)
  assert.equal(nodes(render(),n=>n.props['aria-haspopup']==='dialog').length,1)
  assert.ok(!paths.includes('/portal/requests/new'))
  assert.equal(nodes(render(),n=>n.props['aria-controls']==='cd-list').length,5)
  assert.equal(nodes(render(),n=>n.type==='badge' && n.props.status==='PENDING')[0].props.label,'Chờ xử lý nội bộ')
  assert.match(calls[0].path,/displayStatus=ACTION_REQUIRED&/)
  for(const path of ['/portal/issues?id=i','/portal/equipment']) assert.ok(paths.includes(path))
  nodes(render(),n=>n.props.children==='Sau')[0].props.onClick()
  render()
  assert.ok(calls.some(c=>c.path.includes('ACTION_REQUIRED&page=2')))
  pick(1)
  assert.ok(links().includes('/portal/requests/REPAIR'))
  assert.ok(calls.some(c => c.path.includes('AWAITING_INFO&page=1')))
  pick(2)
  assert.ok(links().includes('/portal/requests?status=AWAITING_CUSTOMER_APPROVAL'))
  pick(4)
  pick(3)
  assert.ok(links().includes('/portal/equipment?pendingReceipt=true&q=M%2001'))
})

test('admin site desk scopes all queues and uses the selected site for actions',()=>{
  const {calls,links,render,pick} = desk('CUSTOMER_ADMIN',false,'site-a')
  const paths = links()
  assert.match(calls[0].path,/displayStatus=ACTION_REQUIRED/)
  assert.equal(calls.length,4)
  assert.ok(calls.every(c=>c.path.includes('siteId=site-a&')))
  assert.ok(paths.includes('/portal/issues?displayStatus=ACTION_REQUIRED&siteId=site-a'))
  const all = nodes(render(), n => n.props['aria-label']?.startsWith('Xem tất cả'))[0]
  assert.equal(all.props.state, undefined)
  const detail = nodes(render(), n => n.props.to === '/portal/issues?id=i')[0]
  assert.equal(detail.props.state.issueBackground.pathname, '/portal')
  pick(2)
  assert.ok(links().some(path => path.startsWith('/portal/equipment?pendingReceipt=true&q=M%2001') && path.includes('siteId=site-a')))
  pick(3)
  assert.ok(links().includes('/portal/requests?siteId=site-a'))
  assert.ok(links().includes('/portal/requests/sr'))
  assert.ok(paths.includes('/portal/maintenance?siteId=site-a'))
  for(const path of ['/portal/locations/site-a#section=equipment','/portal/locations/site-a#section=users','/portal/issues?id=i'])
    assert.ok(paths.includes(path))
  assert.ok(!paths.some(path=>path.startsWith('/portal/site-info')))
  assert.equal(nodes(render(),n=>n.props['aria-haspopup']==='dialog').length,1)
})

test('manager starts with all pending reports and uses site equipment links',()=>{
  const {calls,links} = desk('CUSTOMER_SITE_MANAGER')
  const paths = links()
  assert.match(calls[0].path,/displayStatus=ACTION_REQUIRED/)
  assert.equal(calls.length,4)
  assert.ok(paths.includes('/portal/site-info#section=equipment'))
  assert.ok(paths.includes('/portal/site-info#section=users'))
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
  const {calls,render} = desk('CUSTOMER_ADMIN',true)
  const tree=render()
  assert.equal(nodes(tree,n=>n.props.role==='alert').length,1)
  assert.equal(nodes(tree,n=>n.type==='strong' && n.props.children===0).length,0)
  nodes(tree,n=>n.props.children==='Thử lại')[0].props.onClick()
  render()
  assert.equal(calls.at(-1).revision,1)
})

test('sending a request opens the first page of sent requests',()=>{
  const {render,calls,links,pick,send}=desk('CUSTOMER_SITE_MANAGER')
  pick(2)
  nodes(render(),n=>n.props.children==='Sau')[0].props.onClick()
  send()
  assert.ok(links().includes('/portal/requests'))
  assert.ok(calls.some(c=>c.revision===1 && c.path==='/service-requests?page=1&pageSize=5'))
  assert.ok(!calls.some(c=>c.path.includes('sort=-createdAt') || c.area==='maintenance'))
})

test('sent requests can be filtered by status without changing the total card',()=>{
  const {render,calls,pick}=desk('CUSTOMER_SITE_MANAGER')
  pick(3)
  const filter=nodes(render(),n=>n.props['aria-label']==='Trạng thái yêu cầu')[0]
  assert.ok(filter)
  filter.props.onChange({target:{value:'PROCESSING'}})
  render()
  assert.ok(calls.some(c=>c.path.includes('/service-requests?status=PROCESSING&page=1&pageSize=5')))
})

test('customer guidance keeps repair requests focused on diagnosis and warranty',()=>{
  const {customerRequestStep}=webTab().load('features/workspace/service-detail-data.ts')
  for(const status of ['NEW','REVIEWING']){
    assert.match(customerRequestStep(status,'REPAIR'),/bảo hành/)
  }
  assert.match(customerRequestStep('AWAITING_INFO','REPAIR'),/Bổ sung/)
})

test('requests show equipment identity and current installation, keeping the link on lookup failure',()=>{
  for(const fail of [false,true]){
    const {render,equipmentCalls,links,pick}=desk('CUSTOMER_ADMIN',fail)
    pick(1)
    const rows=nodes(render(),n=>n.props.equipmentId)
    assert.equal(rows.length,2)
    const texts=rows.map(n=>nodes(n.type(n.props),el=>el.type==='small').map(el=>el.props.children).flat().join(''))
    assert.ok(texts.every(t=>fail ? t.includes('Chưa tải được') : t.includes('Máy bơm · NK26-003') && t.includes('An Phúc · Tầng 1 › Phòng 101')))
    assert.deepEqual(equipmentCalls.filter(c=>c.area==='assetM2').map(c=>c.path),['/equipment/eq-REPAIR','/equipment/eq-WARRANTY'])
    assert.ok(links().includes('/portal/requests/REPAIR'))
  }
})
