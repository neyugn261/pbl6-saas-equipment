import assert from 'node:assert/strict'
import test from 'node:test'
import { hooks, nodes, webTab } from './helpers/web-tab.mjs'

test('member navigation limits the portal to site assets, own reports and account', () => {
  const tab=webTab()
  const {navigationFor}=tab.load('features/workspace/role-workspace.ts')
  const {home,creators}=tab.load('auth/access.ts')
  assert.equal(home(['CUSTOMER_USER']),'/portal/member')
  assert.ok(!creators.includes('CUSTOMER_USER'))
  assert.ok(creators.includes('CUSTOMER_SITE_MANAGER'))
  assert.deepEqual(Array.from(navigationFor(['CUSTOMER_USER']),n=>n.path).sort(),
    ['/portal/issues','/portal/member/equipment','/portal/notifications','/portal/profile'])
})

test('QR requires active membership and falls back to customer admin without a site manager', async () => {
  const tab=webTab(), host=hooks(), calls=[]
  let scan={membership:'NONE',customerSiteId:'site-a',id:'device',status:'ACTIVE'}
  const {MemberQr}=tab.load('routes/SiteMembers.tsx',{ './location-order': tab.load('routes/location-order.ts'),
    './administration-ui':{}, './administration-form':{},
    react:host.react,'react/jsx-runtime':host.jsx,
    'react-router-dom':{Link:'link',useNavigate:()=>path=>calls.push(path)},
    '../auth/session':tab.session,
    '../components/PageTitle':{PageTitle:'title'},
    '../features/workspace/service-detail-data':{},
    './SiteIssues':{IssueImages:'upload',reports:'/reports'},
    '../api/client':{api:{
      organization:async path=>calls.push(path),
      requestsLive:async (path,{body})=>{calls.push([path,body.qrToken,body.equipmentId]);return {id:'report'}}
    }},
    './registration-data':{useDirectory:()=>({value:scan}),errorText:e=>e.message}
  },{FormData:class {getAll(){return []} get(name){return name}}})
  const render=()=>host.render(MemberQr,{token:'qr-code'})
  const forms=()=>nodes(render(),n=>n.type==='form')
  for(const membership of ['NONE','PENDING','REVOKED','REJECTED']){
    scan={...scan,membership}
    assert.match(JSON.stringify(render()), /Liên hệ quản trị viên doanh nghiệp/)
    assert.equal(nodes(render(),n=>n.type==='button').length,0)
    assert.equal(calls.length,0)
    assert.equal(forms().length,0)
  }
  scan={...scan,membership:'ACTIVE',hasManager:false}
  assert.match(JSON.stringify(render()), /Gửi báo lỗi cho quản trị khách hàng/)
  scan={...scan,hasManager:true}
  assert.match(JSON.stringify(render()), /Gửi báo lỗi cho quản lý cơ sở/)
  await forms()[0].props.onSubmit({preventDefault(){},currentTarget:{}})
  assert.deepEqual(calls[0],['/reports','qr-code','device'])
  assert.equal(calls[1],'/portal/issues?id=report')
})

test('customer admin separates personnel and sites from internal reports', () => {
  const { navigationFor } = webTab().load('features/workspace/role-workspace.ts')
  const nav = Array.from(navigationFor(['CUSTOMER_ADMIN']))
  assert.deepEqual(nav.map(({ group, label, path }) => [group, label, path]), [
    ['Quản lý doanh nghiệp', 'Thông tin doanh nghiệp', '/portal/company'],
    ['Quản lý doanh nghiệp', 'Cơ sở', '/portal/locations'],
    ['Quản lý doanh nghiệp', 'Nhân sự', '/portal/users'],
    ['Quản lý doanh nghiệp', 'Thiết bị', '/portal/equipment'],
    ['Dịch vụ & bảo trì', 'Báo lỗi nội bộ', '/portal/issues'],
    ['Dịch vụ & bảo trì', 'Yêu cầu hỗ trợ', '/portal/requests'],
    ['Dịch vụ & bảo trì', 'Lịch bảo trì', '/portal/maintenance'],
    ['Tiện ích', 'Thông báo', '/portal/notifications'],
    ['Tiện ích', 'Hồ sơ cá nhân', '/portal/profile'],
  ])
  const manager = navigationFor(['CUSTOMER_SITE_MANAGER'])
  assert.deepEqual(Array.from(manager, item => [item.path, item.group]), [
    ['/portal/site-info', 'Doanh nghiệp của bạn'],
    ['/portal/issues', 'Dịch vụ của bạn'],
    ['/portal/requests', 'Dịch vụ & bảo trì'],
    ['/portal/maintenance', 'Dịch vụ & bảo trì'],
    ['/portal/notifications', 'Tiện ích'],
    ['/portal/profile', 'Tiện ích'],
  ])
  assert.ok(!manager.some(item => ['/portal/users', '/portal/locations'].includes(item.path)))
})
