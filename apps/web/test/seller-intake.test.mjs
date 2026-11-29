import test from 'node:test';
import assert from 'node:assert/strict';
import { hooks, nodes, settle, webTab } from './helpers/web-tab.mjs';
function setup(record, {fail=false}={}) {
  const h=hooks(), tab=webTab(async()=>{throw Error('Unexpected fetch');}), calls=[];
  let saved=0;
  const component=tab.load('routes/SellerIntakePanel.tsx', {
    react:h.react,'react/jsx-runtime':h.jsx,'react-router-dom':{Link:'a'},'../auth/session':tab.session,
    '../api/client':{api:{asset:async(path,options)=>{calls.push({path,options});if(fail)throw Error('Connection lost');return {};}}},
    './registration-data':{useDirectory:()=>({}),errorText:error=>error.message},
    './registration-shared':{DirectoryPicker:'picker'},'../features/equipment/spreadsheet':{downloadBlob:()=>{}},
  }).SellerIntakePanel;
  const render=()=>h.render(component,{record,actualDate:'2026-11-01',onSaved:()=>saved++});
  const change=(label,value)=>{const el=nodes(render(),n=>n.type==='label'&&String(n.props.children[0]).startsWith(label))[0];assert.ok(el,label);nodes(el,n=>['input','textarea'].includes(n.type))[0].props.onChange({target:{value}});};
  return {render,change,calls,saved:()=>saved,click:async label=>{const b=nodes(render(),n=>n.type==='button'&&String(n.props.children).startsWith(label))[0];assert.ok(b,label);assert.ok(!b.props.disabled);await b.props.onClick();await settle();}};
}
const base={id:'registration',version:7,status:'DRAFT',importedCommitment:{source:'SELLER_WORKBOOK',warranty:{status:'NO'},maintenance:{status:'UNKNOWN'}},warranty:{mode:'NONE',reason:'Not included'},maintenance:{mode:'UNCONFIRMED'}};
test('seller receipt submits the viewed version and explicit verification evidence',async()=>{
  const app=setup(base);app.change('Bên giao','Seller');app.change('Lý do và căn cứ','Verified signed evidence');
  const form=nodes(app.render(),n=>n.type==='form')[0];await form.props.onSubmit({preventDefault(){}});await settle();
  assert.equal(app.calls[0].path,'/seller-intake/registration/submit');assert.equal(app.calls[0].options.body.expectedVersion,7);assert.equal(app.calls[0].options.body.sellerName,'Seller');assert.equal(app.saved(),1);
});
test('seller corrections require a reason and send the immutable version with independent service choices',async()=>{
  const app=setup(base);await app.click('Đối chiếu / sửa');app.change('Lý do sửa','Correct document date');
  const form=nodes(app.render(),n=>n.type==='form')[0];await form.props.onSubmit({preventDefault(){}});await settle();
  assert.equal(app.calls[0].options.method,'PATCH');assert.equal(app.calls[0].options.body.serviceCommitmentReason,'Correct document date');assert.equal(app.calls[0].options.body.expectedVersion,7);assert.equal(app.calls[0].options.body.serviceCommitment.maintenance.status,'UNKNOWN');assert.equal(app.saved(),1);
});
test('waiting recipient uses dispatch and a lost response never reports a saved handover',async()=>{
  const app=setup({...base,sellerWorkflow:{phase:'WAITING_RECIPIENT',frozen:{terms:base.importedCommitment}}},{fail:true});
  await app.click('Kiểm tra người nhận');assert.equal(app.calls[0].path,'/seller-intake/registration/dispatch');assert.equal(app.saved(),0);assert.match(JSON.stringify(app.render()),/Connection lost/);
});
test('completed seller receipt keeps its sent snapshot and offers no write action',()=>{
  const app=setup({...base,status:'COMPLETED',sellerWorkflow:{phase:'COMPLETED',frozen:{assetCode:'Original-00001'}}});assert.match(JSON.stringify(app.render()),/Original-00001/);assert.equal(nodes(app.render(),n=>n.type==='form'||n.type==='button').length,0);
});

function accountSetup({admin=true,otherCustomer=false,fail=false}={}) {
  const h=hooks(),tab=webTab(async()=>{throw Error('Unexpected fetch');}),calls=[];
  let failed=fail;
  const component=tab.load('routes/SellerIntakePanel.tsx',{
    react:h.react,'react/jsx-runtime':h.jsx,'react-router-dom':{Link:'a'},
    '../auth/session':{useSession:()=>({profile:{userType:'TENANT_STAFF',roles:[admin?'TENANT_ADMIN':'SERVICE_MANAGER']}})},
    '../api/client':{api:{identity:async(path)=>{calls.push({path});return {status:'ACTIVE',userType:'CUSTOMER',roles:['CUSTOMER_ADMIN'],customerId:otherCustomer?'other-customer':null};},organization:async(path,options)=>{calls.push({path,options});if(failed){failed=false;throw Error('Connection lost');}return {};}}},
    './registration-data':{useDirectory:()=>({value:{state:'MISSING_MEMBERSHIP',ready:false}}),errorText:e=>e.message},
    './registration-shared':{DirectoryPicker:'picker'},'../features/equipment/spreadsheet':{downloadBlob:()=>{}},
  }).SellerRecipientReadiness;
  const render=()=>h.render(component,{customerId:'customer-a',revision:0});
  const choose=()=>{nodes(render(),n=>n.type==='picker')[0].props.onChange('recipient');nodes(render(),n=>n.type==='input')[0].props.onChange({target:{checked:true}});};
  const click=async()=>{const button=nodes(render(),n=>n.type==='button')[0];assert.ok(!button.props.disabled);button.props.onClick();await settle();};
  return {render,calls,choose,click};
}
test('seller account integration is limited to Tenant Admin and explicit correct-customer confirmation',async()=>{
  assert.equal(nodes(accountSetup({admin:false}).render(),n=>n.type==='picker'||n.type==='button').length,0);
  const app=accountSetup();assert.ok(nodes(app.render(),n=>n.type==='button')[0].props.disabled);app.choose();await app.click();
  assert.equal(app.calls[0].path,'/users/recipient');assert.equal(app.calls[1].path,'/customers/customer-a/memberships');
  assert.equal(app.calls[1].options.body.userId,'recipient');assert.match(JSON.stringify(app.render()),/Đã gắn membership/);
});
test('seller account integration never moves an account known to belong to another customer',async()=>{
  const app=accountSetup({otherCustomer:true});app.choose();await app.click();assert.equal(app.calls.length,1);assert.match(JSON.stringify(app.render()),/đang thuộc khách khác/);
});
test('seller account integration retains a failed link for retry without claiming readiness',async()=>{
  const app=accountSetup({fail:true});app.choose();await app.click();assert.match(JSON.stringify(app.render()),/Connection lost/);assert.equal(nodes(app.render(),n=>n.props?.role==='status').length,0);
  await app.click();assert.equal(app.calls.filter(c=>c.options?.method==='POST').length,2);assert.match(JSON.stringify(app.render()),/Đã gắn membership/);
});
