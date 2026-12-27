import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { RefreshCw, CalendarDays, CircleCheck, Clock, Inbox, Pause, Wrench } from "lucide-react";
import type { Page } from "../../types/domain";
import { PageTitle } from "../../components/PageTitle";
import { DirectoryPagination } from "../../routes/registration-shared";
import { ServiceCard } from "./ServiceDetailUI";
import { Badge, DataState } from "./WorkspaceUI";
import { DeskNavigation, DeskRow } from "./DeskNavigation";
import { formatDate, useWorkspaceData, value, type Row } from "./workspace-data";

type Scope = 'dispatcher' | 'technician';
const groups = {
  CREATED: ["Chờ phân công", "Chọn người và lịch", CalendarDays],
  ASSIGNED: ["Chờ nhận việc", "Lệnh đã phân công", Inbox],
  IN_PROGRESS: ["Đang thực hiện", "Lệnh đang xử lý", Wrench],
  ON_HOLD: ["Tạm dừng", "Kiểm tra lý do", Pause],
  COMPLETED: ["Đã hoàn tất", "Tra cứu báo cáo", CircleCheck],
} as const;

export default function OperationsDesk({desk, admin, branchId}: {desk:Scope;admin:boolean;branchId?:string}) {
  const [params, setParams] = useSearchParams();
  const [revision, refresh] = useState(0);
  const [search, setSearch] = useState("");
  const technician = desk === 'technician';
  const branchScope = branchId ? '&branchId=' + encodeURIComponent(branchId) : '';
  const showFilter = admin && (technician || !branchId);
  const choices = useWorkspaceData<Page<Row>>(technician?'workorders':'organization',
    showFilter ? (technician?'/technicians':'/branches')+'?page=1&pageSize=100'+branchScope : null,revision);
  const filter = technician ? 'technicianId' : 'branchId';
  const selected = showFilter ? params.get(filter) || '' : '';
  const scope = branchScope + (selected ? '&'+filter+'='+encodeURIComponent(selected) : technician && !admin ? '&mine=true' : '');
  const statuses: (keyof typeof groups)[] = technician
    ? ['ASSIGNED','IN_PROGRESS','ON_HOLD','COMPLETED'] : ['CREATED','ASSIGNED','IN_PROGRESS','ON_HOLD'];
  const active = statuses.find(s=>s===params.get('status')) ?? statuses[0];
  const url = (status:string) => '/app/dashboard?desk='+desk+'&status='+status+scope;
  const page = Math.max(1,parseInt(params.get('page')||'1',10)||1);
  const path = (status:string) => '/work-orders?status='+status+scope;
  const results = useWorkspaceData<Page<Row>>('workorders',path(active)+'&pageSize=20&page='+page+
    (search.trim()?'&q='+encodeURIComponent(search.trim()):''),revision);
  const countPath = (index:number) => path(statuses[index])+'&pageSize=1&page=1';
  const counts = [
    useWorkspaceData<Page<Row>>('workorders',countPath(0),revision),
    useWorkspaceData<Page<Row>>('workorders',countPath(1),revision),
    useWorkspaceData<Page<Row>>('workorders',countPath(2),revision),
    useWorkspaceData<Page<Row>>('workorders',countPath(3),revision),
  ];
  const metrics = statuses.map((key,i)=>({
    key,label:groups[key][0], hint:groups[key][1], icon:groups[key][2],
    to:url(key), unit:'lệnh', count:counts[i].data?.total,state:counts[i],
  }));
  function changePage(n:number) {
    const next = new URLSearchParams(params);
    next.set('page',String(n));
    setParams(next,{replace:true});
  }
  return <div className="ws-page service-desk">
    <header className="page-title-header">
      <div><PageTitle title="Bàn làm việc"/>
        <p>{technician ? (admin ? 'Kỹ thuật viên · Theo dõi lệnh theo người phụ trách' : 'Kỹ thuật viên · Lệnh được giao cho tôi') : 'Điều phối viên · Theo dõi phân công và tiến độ'}</p>
      </div>
      <div className="desk-actions">
        {showFilter && <select aria-label={technician?'Kỹ thuật viên':'Chi nhánh'} value={selected}
          onChange={e=>setParams({desk,status:active,...(branchId ? {branchId} : {}),[filter]:e.target.value})}>
          <option value="">{technician?'Tất cả kỹ thuật viên':'Tất cả chi nhánh'}</option>
          {choices.data?.items.map(row=><option key={String(row.id)} value={String(row.id)}>{value(row.fullName??row.name)} · {value(row.employeeCode??row.code)}</option>)}
        </select>}
        <button className="ws-button ws-button--secondary" onClick={()=>refresh(v=>v+1)}><RefreshCw size={16}/>Làm mới</button>
        {!technician && <Link className="ws-button" to={'/app/technicians'+branchScope.replace('&','?')}><Clock size={16}/>Đội ngũ kỹ thuật</Link>}
      </div>
    </header>
    {admin && choices.error && <p role="alert">{choices.error}</p>}
    <DeskNavigation metrics={metrics} active={active} links={[
      ['Lệnh công việc','/app/work-orders?view=list'+branchScope],['Yêu cầu dịch vụ','/app/service-requests'+branchScope.replace('&','?')],
      ...(!technician ? [['Kỹ thuật viên sẵn sàng','/app/technicians?status=AVAILABLE'+branchScope] as [string,string]]:[])
    ]}>
      <ServiceCard title={groups[active][0]} flushBody actions={<div className="desk-actions">
        <input type="search" aria-label="Tìm lệnh" placeholder="Tìm mã hoặc tên lệnh…" value={search} maxLength={100}
          onChange={e=>{setSearch(e.target.value);if(page!==1)changePage(1)}}/></div>}>
        <DataState {...results} retry={()=>refresh(v=>v+1)}>
          {results.data?.items.map(row => (
            <DeskRow key={String(row.id)} action={{to:'/app/work-orders/'+row.id}}
              code={value(row.workOrderNo)} title={value(row.title)}
              detail={row.scheduledStart ? formatDate(row.scheduledStart,true) : 'Chưa có lịch'}
              status={<Badge status={row.status}/>}/>
          ))}
          {!results.data?.items.length && <p className="desk-empty">Không có lệnh phù hợp.</p>}
          {results.data && <DirectoryPagination page={page} total={results.data.total} label="lệnh" onChange={changePage}/>}
        </DataState>
      </ServiceCard>
    </DeskNavigation>
  </div>
}
