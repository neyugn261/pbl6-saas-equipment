import test from "node:test";
import assert from "node:assert/strict";
import {webTab,hooks,nodes} from "./helpers/web-tab.mjs";

const tab=webTab();
const {mergeCases,filterCases,readPages}=tab.load("features/workspace/service-cases.ts");
const sr={id:"s",requestNo:"SR-9",title:"Máy nén",type:"REPAIR",priority:"HIGH",status:"PROCESSING",createdAt:"2026-10-01"};
const active={id:"w",workOrderNo:"WO-10",serviceRequestId:"s",type:"REPAIR",status:"ACCEPTED",createdAt:"2026-10-04",currentTechnicianId:"t1"};
const inspection={...active,id:"old",workOrderNo:"WO-6",type:"INSPECTION",status:"COMPLETED",createdAt:"2026-10-03",currentTechnicianId:null};
const maintenance={id:"m",workOrderNo:"WO-5",type:"MAINTENANCE",maintenanceTaskId:"task",status:"CREATED",scheduledStart:"2026-10-05T01:00:00.000Z",priority:"NORMAL"};
const filter=(cases,params)=>filterCases(cases,new URLSearchParams(params));
test("one case per request with active work first and all previous WO numbers searchable",()=>{
  const cases=mergeCases([sr],[inspection,{...inspection,id:"x",createdAt:"2026-11-05",status:"CANCELLED"},active,maintenance]);
  assert.equal(cases.length,2);
  assert.equal(cases[0].order.id,"w");
  assert.equal(cases[0].stage,"working");
  assert.equal(cases[0].href,"/app/service-requests/s");
  for(const q of ["wo-6","WO-10","sr-9","MÁY NÉN"]) assert.equal(filter(cases,{q})[0].id,"s");
  assert.equal(filter(cases,{stage:"dispatch"})[0].href,"/app/work-orders/m");
  assert.equal(filter(cases,{type:"INSPECTION"}).length,1);
  assert.equal(filter(cases,{priority:"HIGH",type:"MAINTENANCE"}).length,0);
  assert.equal(filter(cases,{sort:"-priority"})[0].id,"s");
});
test("request stages stay distinct from work order stages across reassignment and confirmation",()=>{
  const stage=(status,order,extra={})=>mergeCases([{...sr,status,...extra}],order?[order]:[])[0].stage;
  assert.equal(stage("NEW"),"intake");
  assert.equal(stage("REVIEWING",inspection),"intake");
  assert.equal(stage("REVIEWING",inspection,{onsite:true,branchId:"b"}),"dispatch");
  assert.equal(stage("AWAITING_INFO",inspection),"customer");
  assert.equal(stage("ACCEPTED",inspection),"dispatch");
  assert.equal(stage("ACCEPTED",active),"working");
  assert.equal(stage("PROCESSING",{...active,status:"ON_HOLD"}),"paused");
  assert.equal(stage("PROCESSING",inspection),"working");
  assert.equal(stage("RESOLVED",inspection),"confirmation");
  assert.equal(stage("CLOSED",active),"done");
  assert.equal(stage("REJECTED"),"done");
  assert.equal(mergeCases([],[{...maintenance,status:"COMPLETED"}])[0].stage,"done");
});
test("old WO filters target the same order, including due maintenance and technician",()=>{
  const rows=mergeCases([sr],[inspection,active,maintenance,{...maintenance,id:"replaced",status:"CANCELLED"}]);
  assert.equal(rows.length,2);
  assert.equal(filter(rows,{orderStatus:"ACCEPTED",technicianId:"t1"}).length,1);
  assert.equal(filter(rows,{status:"ACCEPTED"}).length,0);
  assert.equal(filter(rows,{orderStatus:"COMPLETED",technicianId:"t1"}).length,0);
  assert.equal(filter(rows,{orderType:"MAINTENANCE",scheduledTo:"2026-10-05T01:00:00Z"})[0].id,"m");
  assert.equal(filter(rows,{orderType:"MAINTENANCE",scheduledTo:"2026-10-05T00:59:59Z"}).length,0);
});
test("merge after loading all pages, stop on scope change and propagate incomplete data",async()=>{
  const paths=[];
  const result=await readPages(async path=>{
    paths.push(path);
    return {items:paths.length===1?[inspection]:[active],page:paths.length,total:2,pageSize:1};
  },"/work-orders?branchId=b",()=>true);
  assert.equal(paths[1],"/work-orders?branchId=b&pageSize=100&page=2");
  assert.equal(mergeCases([sr],result)[0].order.id,"w");
  let current=true;
  const late=await readPages(async()=>{current=false;return {items:[sr],page:1,total:2,pageSize:1}},"/service-requests",()=>current);
  assert.equal(late.length,0);
  await assert.rejects(readPages(async()=>({items:[],page:1,total:1,pageSize:100}),"/service-requests",()=>true));
  await assert.rejects(readPages(async()=>{throw Error("offline")},"/work-orders",()=>true),/offline/);
});
test("previous orders open inline, only the current one offers coordination, back state is retained",()=>{
  const h=hooks();
  let params=new URLSearchParams(), options;
  const mod=tab.load("features/workspace/service-request/ManagerOrderSummary.tsx",{
    "react/jsx-runtime":h.jsx,
    "react-router-dom":{useLocation:()=>({state:{returnTo:"/app/service-requests?stage=working"},hash:"#section=report"}),useSearchParams:()=>[params],useNavigate:()=>(next,opts)=>{assert.equal(next.hash,"#section=report");params=new URLSearchParams(next.search);options=opts}},
    "../ServiceManagerWorkOrder":{__esModule:true,default:"order"},
    "../workspace-data":{statusNames:{}},
    "../service-detail-data":{serviceLabels:{}},
  });
  const render=()=>h.render(mod.default,{requestId:"s",orders:[active,inspection],activeId:"w",revision:0,canCoordinate:true});
  const detail=()=>nodes(render(),n=>n.type==="order")[0].props;
  assert.equal(detail().embeddedId,"w");
  assert.equal(detail().readOnly,false);
  nodes(render(),n=>n.type==="select")[0].props.onChange({target:{value:"old"}});
  assert.equal(detail().embeddedId,"old");
  assert.equal(detail().readOnly,true);
  assert.equal(options.state.returnTo,"/app/service-requests?stage=working");
});
