import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, getViewKey } from "../../api/client";
import { getSessionGeneration } from "../../auth/session";
import { PriorityBadge } from "../../components/Badges";
import type { Page } from "../../types/domain";
import { Refresh, ServiceQueue } from "./OperationsPages";
import { useListQuery } from "./use-list-query";
import { Badge, DataState, EmptyState, PageHeading, Pagination, RelatedName, EquipmentIdentity } from "./WorkspaceUI";
import TableToolbar from "./TableToolbar";
import { formatDate, requestStatusLabels, statusNames, value, type Row } from "./workspace-data";
import { serviceLabels } from "./service-detail-data";
import { filterCases, mergeCases, readPages, stages, type ServiceCase } from "./service-cases";

const base = "/app/service-requests";
const context = {
  branchId:"Chi nhánh đã chọn",customerId:"Khách hàng đã chọn",equipmentId:"Thiết bị đã chọn",
  siteId:"Cơ sở đã chọn",technicianId:"Kỹ thuật viên đã chọn",serviceRequestId:"Yêu cầu đã chọn",
  unallocated:"Phân bổ chi nhánh",scheduledFrom:"Lịch từ",scheduledTo:"Lịch đến",
  status:"Yêu cầu",orderStatus:"Lệnh",orderType:"Loại lệnh",
};
const types = ["REPAIR","WARRANTY","INSPECTION","MAINTENANCE"];
type Item = Row & {id:string};
function useCases(params:URLSearchParams,revision:number){
  const generation=getSessionGeneration(), branch=getViewKey();
  const scope=new URLSearchParams();
  for(const key of ["branchId","customerId","equipmentId","unallocated"]) {
    const v=params.get(key);
    if(v) scope.set(key,v);
  }
  scope.set("sort","-createdAt");
  const orderPath="/work-orders?"+scope;
  if(params.get("siteId")) scope.set("siteId",params.get("siteId")!);
  const requestPath="/service-requests?"+scope;
  const key=JSON.stringify([generation,branch,requestPath,revision]);
  const [state,setState]=useState<{key:string;rows?:ServiceCase[];error?:string}>();
  useEffect(()=>{
    let active=true;
    const current=()=>active && generation===getSessionGeneration() && branch===getViewKey();
    void Promise.all([
      readPages(path=>api.requestsLive<Page<Item>>(path),requestPath,current),
      readPages(path=>api.workorders<Page<Item>>(path),orderPath,current),
    ]).then(([requests, orders])=>{
      if(current()) setState({key,rows:mergeCases(requests,orders)});
    }).catch(cause=>{
      if(current()) setState({key,error:cause instanceof Error?cause.message:"Chưa tải đủ yêu cầu và lệnh công việc."});
      active=false;
    });
    return ()=>{active=false};
  },[key,branch,generation,orderPath,requestPath]);
  return state?.key===key?state:undefined;
}

function filterName(key:keyof typeof context,raw:string){
  if(key==="status"||key==="orderStatus"){
    const labels=key==="status"?requestStatusLabels:statusNames;
    return context[key]+" · "+raw.split(",").map(s=>labels[s]??s).join(", ");
  }
  if(key==="orderType") return serviceLabels[raw]??raw;
  if(key==="scheduledFrom"||key==="scheduledTo") return context[key]+" "+formatDate(raw,true);
  if(key==="unallocated") return raw==="true"?"Chưa phân bổ chi nhánh":"Đã phân bổ chi nhánh";
  return context[key];
}

export default function ManagerServicesPage(){
  const query=useListQuery();
  const {params,change}=query;
  const state=useCases(params,query.revision);
  const results=useMemo(()=>filterCases(state?.rows??[],params),[state,params]);
  const page=Math.min(query.page,Math.max(1,Math.ceil(results.length/20)));
  const rows=results.slice((page-1)*20,page*20);
  const filters=(Object.keys(context) as (keyof typeof context)[]).filter(k=>params.get(k));
  const reset=["q","type","priority","sort","stage",...filters].filter(k=>params.get(k));
  const stage=params.get("stage")||"";
  const returnTo=base+"?"+params;
  return <div className="ws-page">
    <PageHeading title="Quản lý dịch vụ" description="Tiếp nhận yêu cầu, điều phối kỹ thuật viên và theo dõi kết quả sửa chữa, bảo trì." actions={<Refresh onClick={query.refresh}/>}/>
    <section className="ws-card sq-directory">
      <div className="ws-tabs" role="group" aria-label="Giai đoạn xử lý">
        {Object.entries({"":"Tất cả",...stages}).map(([key,label])=>
          <button type="button" key={key} aria-pressed={stage===key&&!params.has("status")&&!params.has("orderStatus")} onClick={()=>change({stage:key,status:"",orderStatus:""})}>{label}</button>)}
      </div>
      <TableToolbar compact query={params.get("q")||""} placeholder="Tìm mã yêu cầu, mã lệnh hoặc tiêu đề…" onQuery={q=>change({q})}
        onReset={reset.length?()=>change(Object.fromEntries(reset.map(k=>[k,""]))):undefined}>
        <label>Loại dịch vụ<select value={params.get("type")||""} onChange={e=>change({type:e.target.value,orderType:""})}>
          <option value="">Tất cả loại</option>{types.map(t=><option value={t} key={t}>{serviceLabels[t]}</option>)}
        </select></label>
        <label>Mức ưu tiên<select value={params.get("priority")||""} onChange={e=>change({priority:e.target.value})}>
          <option value="">Tất cả ưu tiên</option><option value="URGENT">Khẩn cấp</option><option value="HIGH">Cao</option><option value="NORMAL">Bình thường</option><option value="LOW">Thấp</option>
        </select></label>
        <label>Sắp xếp<select value={params.get("sort")||"-createdAt"} onChange={e=>change({sort:e.target.value})}>
          <option value="-createdAt">Mới trước</option><option value="createdAt">Cũ trước</option>
          <option value="-priority">Ưu tiên cao trước</option><option value="priority">Ưu tiên thấp trước</option>
          <option value="scheduledStart">Lịch sớm trước</option><option value="-scheduledStart">Lịch muộn trước</option>
        </select></label>
      </TableToolbar>
      {!!filters.length&&<div className="sq-switch">{filters.map(k=>
        <button type="button" key={k} onClick={()=>change({[k]:""})}>{filterName(k,params.get(k)!)} ×</button>)}</div>}
      <DataState loading={!state} error={state?.error} retry={query.refresh}>
        {rows.length?<ServiceQueue enabled unified rows={rows}>
          <div className="ws-table-wrap"><table className="ws-table">
            <thead><tr>{["Hồ sơ","Khách hàng / Thiết bị","Ưu tiên","Trạng thái","Kỹ thuật viên","Lịch dự kiến","Thao tác"].map(t=><th scope="col" key={t}>{t}</th>)}</tr></thead>
            <tbody>{rows.map(c=><tr key={c.id}>
              <td data-label="Hồ sơ"><Link to={c.href} state={{returnTo}} className="ws-text-link ws-request-number">{c.code}</Link>
                <strong className="ws-request-title">{value(c.title)}</strong><small className="ws-request-type">{serviceLabels[String(c.type)]??value(c.type)} · {formatDate(c.createdAt)}</small></td>
              <td data-label="Khách hàng / Thiết bị"><RelatedName area="organization" path={c.customerId?"/customers/"+c.customerId:null} initial={c.customerName}/><EquipmentIdentity equipmentId={c.equipmentId} showCurrentSite/></td>
              <td data-label="Ưu tiên"><PriorityBadge priority={value(c.priority,"NORMAL")}/></td>
              <td data-label="Trạng thái"><Badge status={c.status} label={!c.showOrder?requestStatusLabels[c.status]:undefined}/></td>
              <td data-label="Kỹ thuật viên">{c.showOrder&&c.order?.currentTechnicianId?value(c.order.currentTechnicianName,"Đã phân công"):"—"}</td>
              <td data-label="Lịch dự kiến">{c.showOrder&&c.order?.scheduledStart?formatDate(c.order.scheduledStart,true):"—"}</td>
              <td data-label="Thao tác"><Link className="ws-text-link" to={c.href} state={{returnTo}}>Xem hồ sơ</Link></td>
            </tr>)}</tbody>
          </table></div>
        </ServiceQueue>:<EmptyState title="Không có hồ sơ phù hợp" description="Thử đổi giai đoạn hoặc xóa bộ lọc."/>}
        <Pagination page={page} total={results.length} onChange={query.turnPage}/>
      </DataState>
    </section>
  </div>
}
