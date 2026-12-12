import test from 'node:test'
import assert from 'node:assert/strict'
import { hooks, nodes as findNodes, settle, webTab } from './helpers/web-tab.mjs'
const nodes=(tree,type)=>findNodes(tree,node=>node.type===type)

function setup(fetch,{plans=[],search=''}={}){
  const tab=webTab(fetch),host=hooks()
  const data=tab.load('features/public/public-data.ts',{react:host.react,'../../api/config':tab.config})
  const pages=tab.load('features/public/PublicWebsite.tsx',{
    react:host.react,'react/jsx-runtime':host.jsx,'react-router-dom':{Link:'link',useSearchParams:()=>[new URLSearchParams(search)],useLocation:()=>({pathname:'/',hash:''})},
    'lucide-react':Object.fromEntries(['ArrowRight','Check','Menu','Wrench','Package','CalendarDays','ClipboardList','ShieldCheck','ArrowUpRight'].map(k=>[k,'icon'])),
    '../../auth/session':{useSession:()=>({profile:null})},'../platform/platform-data':tab.load('features/platform/platform-data.ts'),
    './public-data':{...data,usePublicPlans:()=>({plans,error:'',retry(){}})},'./public.css':{},'./ProductShowcase':{__esModule:true,default:'product-showcase'},
  },{document:{title:'',getElementById:()=>null},window:{scrollTo(){}}})
  let tree
  const render=()=>tree=host.render(pages.RegistrationPage)
  const fill=(name,value)=>{nodes(render(),'input').find(n=>n.props.name===name).props.onChange({target:{value}})}
  const estimates=()=>Object.fromEntries(nodes(render(),'input').filter(n=>['estimatedEquipment','estimatedUsers','estimatedBranches'].includes(n.props.name)).map(n=>[n.props.name,n.props.value]))
  const submit=()=>nodes(render(),'form')[0].props.onSubmit({preventDefault(){}})
  const valid=()=>{for(const [key,value]of Object.entries({legalName:'Demo Vendor',taxCode:'123456789',address:'Demo address',contactName:'Demo contact',email:'contact@example.invalid',phone:'0900000000'}))fill(key,value)}
  return {tab,host,data,pages,render,fill,submit,valid,estimates,get tree(){return tree}}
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
test('preselected package fills and submits estimated equipment, users and branches from its quotas',async()=>{
  const plan={id:'standard',name:'Standard',monthlyPrice:1499000,equipmentLimit:3000,userLimit:50,branchLimit:5}
  let submitted
  const s=setup(async(_url,options)=>{submitted=JSON.parse(options.body);return Response.json({reference:'DK-PLAN'})},{plans:[plan],search:'?planId=standard'})
  s.render()
  assert.deepEqual(s.estimates(),{estimatedEquipment:'3000',estimatedUsers:'50',estimatedBranches:'5'})
  s.valid();s.submit();await settle()
  assert.deepEqual(
    {equipment:submitted.estimatedEquipment,users:submitted.estimatedUsers,branches:submitted.estimatedBranches},
    {equipment:3000,users:50,branches:5},
  )
})
test('changing package replaces all three estimates and keeps them editable',()=>{
  const plans=[
    {id:'basic',name:'Basic',monthlyPrice:499000,equipmentLimit:500,userLimit:10,branchLimit:1},
    {id:'premium',name:'Premium',monthlyPrice:2999000,equipmentLimit:10000,userLimit:150,branchLimit:20},
  ]
  const s=setup(async()=>Response.json({}),{plans})
  const select=nodes(s.render(),'select')[0]
  select.props.onChange({target:{value:'basic'}})
  assert.deepEqual(s.estimates(),{estimatedEquipment:'500',estimatedUsers:'10',estimatedBranches:'1'})
  s.fill('estimatedEquipment','420')
  assert.equal(s.estimates().estimatedEquipment,'420')
  nodes(s.render(),'select')[0].props.onChange({target:{value:'premium'}})
  assert.deepEqual(s.estimates(),{estimatedEquipment:'10000',estimatedUsers:'150',estimatedBranches:'20'})
})
