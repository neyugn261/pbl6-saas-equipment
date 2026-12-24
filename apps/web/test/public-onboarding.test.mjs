import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { hooks, nodes as findNodes, settle, webTab } from './helpers/web-tab.mjs'
const nodes=(tree,type)=>findNodes(tree,node=>node.type===type)
const divisions=[{code:'01',name:'Thành phố Hà Nội',wards:[{code:'00004',name:'Phường Ba Đình'}]},{code:'48',name:'Thành phố Đà Nẵng',wards:[{code:'20275',name:'Phường Hải Châu'}]}]
function setup(fetch,{plans=[],search='',addressState={}}={}){
  const tab=webTab(fetch),host=hooks()
  const data=tab.load('features/public/public-data.ts',{react:host.react,'../../api/config':tab.config})
  const model=tab.load('features/public/registration-model.ts')
  const {default:RegistrationForm}=tab.load('features/public/RegistrationForm.tsx',{
    react:host.react,'react/jsx-runtime':host.jsx,'react-router-dom':{Link:'link',useSearchParams:()=>[new URLSearchParams(search)]},
    'lucide-react':Object.fromEntries(['ArrowRight','Check','LockKeyhole','MapPin'].map(k=>[k,'icon'])),
    '../platform/platform-data':tab.load('features/platform/platform-data.ts'),
    './public-data':{...data,usePublicPlans:()=>({plans,error:'',retry(){}})},
    './registration-model':model,'./vietnam-divisions':{useVietnamDivisions:()=>({divisions,loading:false,error:'',retry(){},...addressState})},
  })
  let tree
  const render=()=>tree=host.render(RegistrationForm)
  const field=name=>findNodes(render(),node=>node.props?.name===name)[0]
  const fill=(name,value)=>field(name).props.onChange({target:{value}})
  const estimates=()=>Object.fromEntries(nodes(render(),'input').filter(n=>['estimatedEquipment','estimatedUsers','estimatedBranches'].includes(n.props.name)).map(n=>[n.props.name,n.props.value]))
  const submit=()=>nodes(render(),'form')[0].props.onSubmit({preventDefault(){}})
  const valid=()=>{for(const [key,value]of Object.entries({legalName:'Demo Vendor',taxCode:'1234567890',provinceCode:'48',wardCode:'20275',addressLine:'12 Nguyễn Văn Linh',contactName:'Demo contact',email:'contact@example.invalid',phone:'0900000000'}))fill(key,value);field('consent').props.onChange({target:{checked:true}})}
  return {tab,host,data,model,render,fill,field,submit,valid,estimates,get tree(){return tree}}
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
  assert.equal(sent.address,'12 Nguyễn Văn Linh, Phường Hải Châu, Thành phố Đà Nẵng');assert.equal(sent.provinceCode,undefined);assert.equal(sent.wardCode,undefined);assert.equal(sent.addressLine,undefined)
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
const plans=[
  {id:'basic',name:'Basic',monthlyPrice:499000,equipmentLimit:500,userLimit:10,branchLimit:1},
  {id:'premium',name:'Premium',monthlyPrice:2999000,equipmentLimit:10000,userLimit:150,branchLimit:20},
]
test('preselected package is read-only, ignores edits and submits exact package quotas',async()=>{
  let submitted
  const s=setup(async(_url,options)=>{submitted=JSON.parse(options.body);return Response.json({reference:'DK-PLAN'})},{plans,search:'?planId=basic'})
  assert.deepEqual(s.estimates(),{estimatedEquipment:'500',estimatedUsers:'10',estimatedBranches:'1'})
  assert.equal(s.field('estimatedEquipment').props.readOnly,true)
  s.fill('estimatedEquipment','999');assert.equal(s.estimates().estimatedEquipment,'500')
  s.valid();s.submit();await settle()
  assert.deepEqual([submitted.estimatedEquipment,submitted.estimatedUsers,submitted.estimatedBranches],[500,10,1])
})
test('changing package resets all limits and consultation remains editable without stale package values',()=>{
  const s=setup(async()=>Response.json({}),{plans})
  s.fill('estimatedEquipment','420');s.fill('interestedPlanId','basic')
  assert.deepEqual(s.estimates(),{estimatedEquipment:'500',estimatedUsers:'10',estimatedBranches:'1'})
  s.fill('interestedPlanId','premium');assert.deepEqual(s.estimates(),{estimatedEquipment:'10000',estimatedUsers:'150',estimatedBranches:'20'})
  s.fill('interestedPlanId','');assert.equal(s.field('estimatedEquipment').props.readOnly,false);assert.equal(s.estimates().estimatedEquipment,'')
  s.fill('estimatedEquipment','420');assert.equal(s.estimates().estimatedEquipment,'420')
})
test('province changes clear the ward and invalid/missing geographic selections cannot be submitted',async()=>{
  let calls=0;const s=setup(async()=>{calls++;return Response.json({reference:'OK'})})
  s.valid();s.fill('provinceCode','01');assert.equal(s.field('wardCode').props.value,'')
  s.fill('wardCode','20275');s.submit();await settle();assert.equal(calls,0);assert.equal(s.field('wardCode').props['aria-invalid'],true)
  s.fill('wardCode','00004');s.submit();await settle();assert.equal(calls,1)
})
test('required consent and independent admin identity are validated before making any request',async()=>{
  let calls=0;const s=setup(async()=>{calls++;return Response.json({reference:'OK'})})
  s.valid();s.field('sameAdmin').props.onChange({target:{checked:false}});s.submit();await settle();assert.equal(calls,0)
  s.fill('adminName','Other Admin');s.fill('adminEmail','other@example.invalid');s.field('consent').props.onChange({target:{checked:false}});s.submit();await settle();assert.equal(calls,0)
  s.field('consent').props.onChange({target:{checked:true}});s.submit();await settle();assert.equal(calls,1)
})
test('invalid email, short phone, tax code, excessive text and non-integer estimates are rejected locally',async()=>{
  let calls=0;const s=setup(async()=>{calls++;return Response.json({})})
  s.valid();for(const [key,value]of Object.entries({email:'a..b@company.vn',phone:'1234',taxCode:'123456789',contactName:'x'.repeat(151),estimatedEquipment:'1e3'}))s.fill(key,value)
  s.submit();await settle();assert.equal(calls,0)
  for(const key of ['email','phone','taxCode','contactName','estimatedEquipment'])assert.equal(s.field(key).props['aria-invalid'],true)
})
test('unavailable selected package and failed address catalogue block submission without losing entered text',async()=>{
  let calls=0;const s=setup(async()=>{calls++;return Response.json({})},{search:'?planId=missing',addressState:{divisions:[],error:'Offline'}})
  s.valid();s.submit();await settle();assert.equal(calls,0);assert.equal(s.field('legalName').props.value,'Demo Vendor');assert.equal(s.field('interestedPlanId').props['aria-invalid'],true)
})
test('payload uses catalogue values even for forged draft estimates, normalizes email/phone and composes address',()=>{
  const model=setup(async()=>{}).model
  const body=model.registrationPayload({provinceCode:'48',wardCode:'20275',addressLine:' 12 Đường A ',email:' Contact@Example.Invalid ',contactName:'Demo',phone:'+84 (90) 123-4567',estimatedEquipment:'999',estimatedUsers:'999',estimatedBranches:'999'},true,divisions,plans[0])
  assert.deepEqual([body.estimatedEquipment,body.estimatedUsers,body.estimatedBranches],[500,10,1]);assert.equal(body.adminEmail,'contact@example.invalid');assert.equal(body.phone,'+84901234567')
})
test('invalid calendar dates, past starts, alphabetic phones and HTML do not pass model validation',()=>{
  const model=setup(async()=>{}).model
  for(const plannedStart of ['2026-02-30','2026-12-12','invalid'])assert.ok(model.validateRegistration({plannedStart},true,true,divisions,undefined,'2026-12-13').plannedStart)
  assert.ok(model.validateRegistration({phone:'abc0901234567',needs:'<script>'},true,true,divisions).phone)
  assert.ok(model.validateRegistration({needs:'<script>'},true,true,divisions).needs)
})
test('bundled administrative catalogue has unique current province and ward codes with preserved leading zeros',()=>{
  const data=JSON.parse(readFileSync(new URL('../public/data/vietnam-divisions.json',import.meta.url),'utf8'))
  assert.equal(data.length,34);const wards=data.flatMap(row=>row.wards);assert.equal(wards.length,3321)
  assert.equal(new Set(data.map(row=>row.code)).size,34);assert.equal(new Set(wards.map(row=>row.code)).size,3321)
  assert.ok(data.every(row=>/^\d{2}$/.test(row.code)&&row.name&&row.wards.every(ward=>/^\d{5}$/.test(ward.code)&&ward.name)))
})
test('address lookup distinguishes failed loads from empty options, retries and uses only the local static catalogue',async()=>{
  const h=hooks(),tab=webTab(async()=>{}),calls=[];let fail=true
  const {useVietnamDivisions}=tab.load('features/public/vietnam-divisions.ts',{react:h.react},{AbortController,fetch:async(url,options)=>{calls.push({url,options});return fail?Response.json({},{status:503}):Response.json(divisions)}})
  h.render(useVietnamDivisions);await settle();let result=h.render(useVietnamDivisions);assert.ok(result.error);assert.equal(result.loading,false)
  fail=false;result.retry();h.render(useVietnamDivisions);await settle();result=h.render(useVietnamDivisions);assert.equal(result.error,'');assert.equal(result.divisions.length,2)
  assert.ok(calls.every(row=>row.url==='/data/vietnam-divisions.json'&&row.options.credentials==='omit'))
})
test('catalogue distinguishes an empty database from HTTP/proxy and invalid payload failures',async()=>{
  for(const response of [
    new Response('Proxy connection refused',{status:502}),
    new Response('<!doctype html><title>web</title>',{headers:{'Content-Type':'text/html'}}),
    Response.json({items:[],total:0,pageSize:0}),
    Response.json({items:null,total:1,pageSize:100}),
  ]){
    const s=setup(async()=>response.clone())
    s.host.render(s.data.usePublicPlans);await settle()
    const result=s.host.render(s.data.usePublicPlans)
    assert.equal(result.plans,null);assert.ok(result.error)
    assert.doesNotMatch(result.error,/doctype|TypeError|refused|127\.0\.0\.1/)
  }
  const s=setup(async()=>Response.json({items:[],total:0,pageSize:100}))
  s.host.render(s.data.usePublicPlans);await settle()
  const result=s.host.render(s.data.usePublicPlans)
  assert.equal(result.plans.length,0);assert.equal(result.error,'')
})

test('catalogue can recover after the backend starts without logging in or reloading the form',async()=>{
  let ready=false,calls=0
  const s=setup(async()=>{calls++;if(!ready)throw new TypeError('Network unavailable')
    return Response.json({items:[{id:'p',name:'Basic',monthlyPrice:499000}],total:1,pageSize:100})})
  s.host.render(s.data.usePublicPlans);await settle()
  let result=s.host.render(s.data.usePublicPlans);assert.ok(result.error);assert.equal(result.plans,null)
  ready=true;result.retry();s.host.render(s.data.usePublicPlans);await settle()
  result=s.host.render(s.data.usePublicPlans)
  assert.equal(result.error,'');assert.equal(result.plans.length,1);assert.equal(calls,2)
})
