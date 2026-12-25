import assert from 'node:assert/strict'
import test from 'node:test'
import { hooks, nodes, webTab } from './helpers/web-tab.mjs'

test('member navigation limits the portal to site assets, own reports and account', () => {
  const tab=webTab()
  const {navigationFor}=tab.load('features/workspace/role-workspace.ts')
  const {home,creators}=tab.load('auth/access.ts')
  assert.equal(home(['CUSTOMER_USER']),'/portal/member')
  assert.ok(!creators.includes('CUSTOMER_USER'))
  assert.deepEqual(Array.from(navigationFor(['CUSTOMER_USER']),n=>n.path).sort(),
    ['/portal/issues','/portal/member/equipment','/portal/notifications','/portal/profile'])
})

test('QR requires active membership and falls back to customer admin without a site manager', async () => {
  const tab=webTab(), host=hooks(), calls=[]
  let scan={membership:'NONE',customerSiteId:'site-a',id:'device',status:'ACTIVE'}
  const {MemberQr}=tab.load('routes/SiteMembers.tsx',{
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
  await nodes(render(),n=>n.type==='button')[0].props.onClick()
  assert.equal(calls[0],'/site-members/site-a/join')
  for(const membership of ['PENDING','REVOKED','REJECTED']){
    scan={...scan,membership}
    assert.equal(forms().length,0)
  }
  scan={...scan,membership:'ACTIVE',hasManager:false}
  assert.match(JSON.stringify(render()), /Gửi báo lỗi cho quản trị khách hàng/)
  scan={...scan,hasManager:true}
  assert.match(JSON.stringify(render()), /Gửi báo lỗi cho quản lý cơ sở/)
  await forms()[0].props.onSubmit({preventDefault(){},currentTarget:{}})
  assert.deepEqual(calls[1],['/reports','qr-code','device'])
  assert.equal(calls[2],'/portal/issues?id=report')
})
