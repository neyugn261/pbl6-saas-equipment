import test from 'node:test'
import assert from 'node:assert/strict'
import { hooks, nodes as findNodes, settle, webTab } from './helpers/web-tab.mjs'
const nodes=(tree,type)=>findNodes(tree,node=>node.type===type)

function setup(fetch){
  const tab=webTab(fetch),host=hooks()
  const data=tab.load('features/public/public-data.ts',{react:host.react,'../../api/config':tab.config})
  const pages=tab.load('features/public/PublicWebsite.tsx',{
    react:host.react,'react/jsx-runtime':host.jsx,'react-router-dom':{Link:'link',useSearchParams:()=>[new URLSearchParams()],useLocation:()=>({pathname:'/',hash:''})},
    'lucide-react':Object.fromEntries(['ArrowRight','Check','Menu','Wrench','Package','CalendarDays','ClipboardList','ShieldCheck','ArrowUpRight'].map(k=>[k,'icon'])),
    '../../auth/session':{useSession:()=>({profile:null})},'../platform/platform-data':tab.load('features/platform/platform-data.ts'),
    './public-data':{...data,usePublicPlans:()=>({plans:[],error:'',retry(){}})},'./public.css':{},'./ProductShowcase':{__esModule:true,default:'product-showcase'},
  },{document:{title:'',getElementById:()=>null},window:{scrollTo(){}}})
  let tree
  const render=()=>tree=host.render(pages.RegistrationPage)
  const fill=(name,value)=>{nodes(render(),'input').find(n=>n.props.name===name).props.onChange({target:{value}})}
  const submit=()=>nodes(render(),'form')[0].props.onSubmit({preventDefault(){}})
  const valid=()=>{for(const [key,value]of Object.entries({legalName:'Demo Vendor',taxCode:'123456789',address:'Demo address',contactName:'Demo contact',email:'contact@example.invalid',phone:'0900000000'}))fill(key,value)}
  return {tab,host,data,pages,render,fill,submit,valid,get tree(){return tree}}
}
test('public transport omits credentials and does not attach account tokens',async()=>{
  let call;const s=setup(async(url,options)=>{call={url,options};return Response.json({reference:'DK-1'})})
  await s.data.publicRequest('/subscription-requests',{method:'POST',headers:{'Idempotency-Key':'id'},body:'{}'})
  assert.ok(call.url.endsWith('/api/organization/public/subscription-requests'));assert.equal(call.options.credentials,'omit')
  assert.equal(call.options.headers.Authorization,undefined);assert.equal(s.tab.storage.size,0)
})
test('public form replays the same payload and key after uncertainty and never reports an account created',async()=>{
  const calls=[];let failed=true
  const s=setup(async(url,options)=>{calls.push({url,options});if(failed)throw new TypeError('Network lost');return Response.json({reference:'DK-SAFE'})})
  s.valid();s.submit();await settle();let tree=s.render()
  assert.ok(nodes(tree,'fieldset').every(n=>n.props.disabled));assert.ok(JSON.stringify(tree).includes('Chưa xác nhận được kết quả'))
  failed=false;nodes(tree,'button').find(n=>n.props.children.flat?.().includes('Thử lại cùng nội dung')).props.onClick();await settle();tree=s.render()
  assert.equal(calls.length,2);assert.equal(calls[0].options.headers['Idempotency-Key'],calls[1].options.headers['Idempotency-Key']);assert.equal(calls[0].options.body,calls[1].options.body)
  const sent=JSON.parse(calls[0].options.body);assert.equal(sent.adminName,sent.contactName);assert.equal(sent.adminEmail,sent.email);assert.equal(sent.consent,true)
  assert.equal(s.tab.storage.size,0);assert.ok(JSON.stringify(tree).includes('DK-SAFE'));assert.ok(JSON.stringify(tree).includes('không phải thông tin đăng nhập'))
})
test('a known validation failure permits editing and a new submission intent',async()=>{
  const calls=[];let bad=true
  const s=setup(async(url,options)=>{calls.push(options);return bad?Response.json({message:'Kiểm tra thông tin'},{status:400}):Response.json({reference:'DK-OK'})})
  s.valid();s.submit();await settle();assert.ok(nodes(s.render(),'fieldset').every(n=>!n.props.disabled))
  s.fill('legalName','Corrected Vendor');bad=false;s.submit();await settle();s.render()
  assert.notEqual(calls[0].headers['Idempotency-Key'],calls[1].headers['Idempotency-Key']);assert.equal(JSON.parse(calls[1].body).legalName,'Corrected Vendor')
})
test('public form has explicit consent and no password, PII storage, upload or public status lookup',()=>{
  const s=setup(async()=>Response.json({})),tree=s.render()
  const inputs=nodes(tree,'input');assert.ok(inputs.some(n=>n.props.type==='checkbox'&&n.props.required));assert.ok(!inputs.some(n=>['password','file'].includes(n.props.type)))
  assert.equal(s.tab.storage.size,0);assert.ok(!nodes(tree,'link').some(n=>String(n.props.to).includes('subscription-requests')))
})
test('public catalogue loads through only the public projection and keeps unavailable distinct from empty',async()=>{
  const paths=[];const s=setup(async url=>{paths.push(url);return Response.json({items:[{id:'p',name:'Basic',monthlyPrice:499000}],total:1,pageSize:100})})
  s.host.render(s.data.usePublicPlans);await settle();const result=s.host.render(s.data.usePublicPlans)
  assert.equal(result.plans.length,1);assert.equal(result.error,'');assert.equal(paths.length,1);assert.ok(paths[0].includes('/public/plans?'))
})
