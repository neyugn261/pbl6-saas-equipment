import test from 'node:test';
import assert from 'node:assert/strict';
import {hooks,nodes,webTab} from './helpers/web-tab.mjs';

function setup(existing,save=async()=>{}) {
  const h=hooks(),tab=webTab(async()=>{throw Error('Unexpected fetch');});
  const helpers=tab.load('features/equipment/maintenance-package-form.ts');
  const Component=tab.load('routes/ServicePackageEditor.tsx',{
    react:h.react,'react/jsx-runtime':h.jsx,'lucide-react':{Plus:'plus',Trash2:'trash'},
    './administration-ui':{AdminDialog:'dialog'},'./registration-data':{errorText:e=>e.message},
    '../auth/session':tab.session,'../features/equipment/maintenance-package-form':helpers,
  },{structuredClone}).ServicePackageEditor;
  let closed=0;
  const render=()=>h.render(Component,{modelName:'Tivi Samsung',existing,close(){closed++;},save});
  const control=label=>{
    const accessible=nodes(render(),n=>['input','select'].includes(n.type)&&n.props['aria-label']===label)[0];
    if(accessible)return accessible;
    const parent=nodes(render(),n=>n.type==='label'&&Array.isArray(n.props.children)&&n.props.children.filter(v=>typeof v==='string'||typeof v==='number').join('').trim()===label)[0];
    assert.ok(parent,`Missing ${label}`);return nodes(parent,n=>['input','select','textarea'].includes(n.type))[0];
  };
  const change=(label,value)=>control(label).props.onChange({target:{value}});
  const click=text=>nodes(render(),n=>n.type==='button'&&(n.props.children===text||Array.isArray(n.props.children)&&n.props.children.includes(text)))[0].props.onClick();
  return {helpers,render,control,change,click,get closed(){return closed;}};
}

test('cadence derives complete visits from month/year terms and rejects a cycle outside the term',()=>{
  const {helpers:h}=setup();
  assert.deepEqual(Array.from(h.packageCadence(12,3,'MONTH').offsets),[3,6,9,12]);
  assert.equal(h.packageCadence(12,6,'MONTH').count,2);
  assert.equal(h.packageCadence(24,1,'YEAR').count,2);
  assert.equal(h.packageCadence(10,3,'MONTH').count,3);
  assert.equal(h.packageCadence(10,3,'MONTH').remainderMonths,1);
  for(const args of [[1,3,'MONTH'],[0,1,'MONTH'],[121,1,'MONTH'],[12,0,'MONTH'],[12,1.5,'MONTH']])assert.ok(h.packageCadence(...args).error);
});

test('new package has no manual visit count, transfers visits between plans and saves derived count',async()=>{
  const calls=[],f=setup(undefined,async input=>{calls.push(input);});
  assert.equal(nodes(f.render(),n=>n.type==='input'&&n.props.value===4).length,0);
  f.change('Mã gói','BT-TEST');f.change('Tên gói','Gói kiểm tra');f.change('Tên kế hoạch','Cơ bản');f.change('Công việc 1','Vệ sinh');
  f.change('Giá trọn gói (VND/thiết bị)','1200000');
  f.click('Thêm kế hoạch công việc');
  const names=nodes(f.render(),n=>n.type==='label'&&Array.isArray(n.props.children)&&n.props.children.includes('Tên kế hoạch'));
  nodes(names[1],n=>n.type==='input')[0].props.onChange({target:{value:'Chuyên sâu'}});
  const tasks=nodes(f.render(),n=>n.type==='label'&&Array.isArray(n.props.children)&&n.props.children.filter(v=>typeof v==='string'||typeof v==='number').join('').trim()==='Công việc 1');
  nodes(tasks[1],n=>n.type==='input')[0].props.onChange({target:{value:'Đo thông số'}});
  for(const visit of [2,4]){
    const group=nodes(f.render(),n=>n.props['aria-label']==='Lần áp dụng cho kế hoạch 2')[0];
    nodes(group,n=>n.type==='input'&&n.props.type==='checkbox')[visit-1].props.onChange({target:{checked:true}});
  }
  const first=nodes(f.render(),n=>n.props['aria-label']==='Lần áp dụng cho kế hoạch 1')[0];
  assert.deepEqual(nodes(first,n=>n.type==='input'&&n.props.type==='checkbox').map(n=>n.props.checked),[true,false,true,false]);
  await nodes(f.render(),n=>n.type==='form')[0].props.onSubmit({preventDefault(){}});
  assert.equal(calls.length,1);assert.equal(calls[0].body.occurrenceCount,4);assert.equal(calls[0].expectedRevision,0);
  assert.deepEqual(Array.from(calls[0].body.plans[0].occurrences),[1,3]);assert.deepEqual(Array.from(calls[0].body.plans[1].occurrences),[2,4]);assert.equal(f.closed,1);
});

test('changing the cycle recomputes visits and an incomplete plan cannot submit',async()=>{
  const calls=[],f=setup(undefined,async input=>calls.push(input));
  f.change('Khoảng cách giữa hai lần bảo trì','6');
  assert.equal(nodes(f.render(),n=>n.type==='input'&&n.props.type==='checkbox').length,2);
  f.change('Tên kế hoạch','Định kỳ');f.change('Công việc 1','Kiểm tra');
  nodes(f.render(),n=>n.type==='input'&&n.props.type==='checkbox')[1].props.onChange({target:{checked:false}});
  await nodes(f.render(),n=>n.type==='form')[0].props.onSubmit({preventDefault(){}});
  assert.equal(calls.length,0);assert.ok(JSON.stringify(nodes(f.render(),n=>n.props.role==='alert')).includes('lần bảo trì: 2'));
  f.change('Thời hạn gói (tháng)','');f.change('Thời hạn gói (tháng)','12');
  assert.equal(nodes(f.render(),n=>n.type==='input'&&n.props.type==='checkbox').length,2);
});

test('historical custom count is preserved during a price revision and errors leave the editor open',async()=>{
  const existing={code:'BT-OLD',revision:2,body:{name:'Gói cũ',durationMonths:12,frequencyUnit:'MONTH',frequencyValue:3,occurrenceCount:2,price:'100000',currency:'VND',plans:[{id:'plan',name:'Kiểm tra',occurrences:[1,2],checklist:[{id:'job',title:'Kiểm tra nguồn',action:'INSPECT',instructions:'',required:true,allowNotApplicable:false}]}]}};
  const calls=[],f=setup(existing,async input=>{calls.push(input);throw Error('Chưa lưu được gói');});
  assert.equal(f.control('Thời hạn gói (tháng)').props.disabled,true);
  assert.equal(f.control('Khoảng cách giữa hai lần bảo trì').props.disabled,true);
  f.change('Giá trọn gói (VND/thiết bị)','200000');
  await nodes(f.render(),n=>n.type==='form')[0].props.onSubmit({preventDefault(){}});
  assert.equal(calls[0].body.occurrenceCount,2);assert.equal(calls[0].expectedRevision,2);assert.equal(existing.body.price,'100000');assert.equal(f.closed,0);
  assert.equal(nodes(f.render(),n=>n.props.role==='alert')[0].props.children,'Chưa lưu được gói');
});

test('model page opens package creation only on demand and passes existing revisions to the editor',()=>{
  let modelStatus = 'ACTIVE';
  const h=hooks(),tab=webTab(async()=>{throw Error('Unexpected fetch');});const existing={id:'package',code:'BT-01',revision:1,status:'ACTIVE',body:{name:'Gói chuẩn',durationMonths:12,frequencyUnit:'MONTH',frequencyValue:3,occurrenceCount:4,price:'1200000',plans:[]}};
  const Component=tab.load('routes/ServiceModelDetail.tsx',{
    react:h.react,'react/jsx-runtime':h.jsx,'lucide-react':{Plus:'plus'},'./ServicePackageEditor':{ServicePackageEditor:'package-editor'},
    '../components/Badges':{StatusBadge:'badge'},'../features/workspace/ServiceDetailUI':{ServiceCard:'card',ServiceFacts:'facts'},'../api/client':{api:{}},
    '../auth/session':{...tab.session,useSession:()=>({profile:{roles:['SERVICE_MANAGER']}})},
    './registration-data':{errorText:e=>e.message,useDirectory:(_area,path)=>({loading:false,error:'',value:path.startsWith('/equipment-models/')?{name:'Model test',status:modelStatus}:path.startsWith('/maintenance-packages/')?{items:[existing]}:{items:[]}})},
    './registration-shared':{SetupPage:'page',LoadState:'load'},
  }).ServiceModelDetail;
  const render=()=>h.render(Component,{modelId:'model',back:'/app/service-catalogue'});
  assert.equal(nodes(render(),n=>n.type==='form'||n.type==='package-editor').length,0);
  const card=nodes(render(),n=>n.type==='card'&&n.props.title==='Gói bảo trì theo model')[0];card.props.actions.props.onClick();
  let editor=nodes(render(),n=>n.type==='package-editor')[0];assert.ok(editor);assert.equal(editor.props.existing,undefined);editor.props.close();
  nodes(render(),n=>n.type==='button'&&n.props.children==='Tạo phiên bản mới')[0].props.onClick();editor=nodes(render(),n=>n.type==='package-editor')[0];assert.equal(editor.props.existing.code,'BT-01');
  modelStatus = 'INACTIVE';
  const inactive = render();
  assert.equal(nodes(inactive, n => n.type === 'package-editor').length, 0);
  assert.equal(nodes(inactive, n => n.type === 'button' && n.props.children === 'Tạo phiên bản mới').length, 0);
  assert.equal(nodes(inactive, n => n.type === 'card' && n.props.title === 'Gói bảo trì theo model')[0].props.actions, false);
});
