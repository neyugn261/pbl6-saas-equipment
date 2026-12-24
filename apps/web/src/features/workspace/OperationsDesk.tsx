import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarDays, CircleCheck, Clock, Eye, Inbox, Pause, Wrench } from "lucide-react";
import type { Page } from "../../types/domain";
import { PageTitle } from "../../components/PageTitle";
import { DirectoryPagination } from "../../routes/registration-shared";
import { ServiceCard } from "./ServiceDetailUI";
import { Badge, DataState } from "./WorkspaceUI";
import { DeskNavigation } from "./DeskNavigation";
import { formatDate, useWorkspaceData, value, type Row } from "./workspace-data";

type Scope = 'dispatcher' | 'technician';
const groups = {
  CREATED: ["Chờ phân công", "Chọn người và lịch", CalendarDays],
  ASSIGNED: ["Chờ nhận việc", "Lệnh đã phân công", Inbox],
  IN_PROGRESS: ["Đang thực hiện", "Lệnh đang xử lý", Wrench],
  ON_HOLD: ["Tạm dừng", "Kiểm tra lý do", Pause],
  COMPLETED: ["Đã hoàn tất", "Tra cứu báo cáo", CircleCheck],
} as const;

export default function OperationsDesk({desk, admin}: {desk:Scope;admin:boolean}) {
  const [params, setParams] = useSearchParams();
  const [revision, refresh] = useState(0);
  const [search, setSearch] = useState("");
  const technician = desk === 'technician';
  const choices = useWorkspaceData<Page<Row>>(technician?'workorders':'organization',
    admin ? (technician?'/technicians':'/branches')+'?page=1&pageSize=100' : null,revision);
  const filter = technician ? 'technicianId' : 'branchId';
  const selected = admin ? params.get(filter) || '' : '';
  const scope = selected ? '&'+filter+'='+encodeURIComponent(selected) : technician && !admin ? '&mine=true' : '';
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
      <PageTitle title={technician ? (admin?'Công việc kỹ thuật viên':'Công việc của tôi') : 'Điều phối công việc'}/>
      <div className="desk-actions">
        {admin && <select aria-label={technician?'Kỹ thuật viên':'Chi nhánh'} value={selected}
          onChange={e=>setParams({desk,status:active,[filter]:e.target.value})}>
          <option value="">{technician?'Tất cả kỹ thuật viên':'Tất cả chi nhánh'}</option>
          {choices.data?.items.map(row=><option key={String(row.id)} value={String(row.id)}>{value(row.fullName??row.name)} · {value(row.employeeCode??row.code)}</option>)}
        </select>}
        <button className="ws-button ws-button--secondary" onClick={()=>refresh(v=>v+1)}>Làm mới</button>
        {!technician && <Link className="ws-button" to="/app/technicians"><Clock size={16}/>Đội ngũ kỹ thuật</Link>}
      </div>
    </header>
    {admin && choices.error && <p role="alert">{choices.error}</p>}
    <DeskNavigation metrics={metrics} active={active} links={[
      ['Lệnh công việc','/app/work-orders?view=list'],['Yêu cầu dịch vụ','/app/service-requests'],
      ...(!technician ? [['Kỹ thuật viên sẵn sàng','/app/technicians?status=AVAILABLE'] as [string,string]]:[])
    ]}>
      <ServiceCard title={groups[active][0]} flushBody actions={<div className="desk-actions">
        <input type="search" aria-label="Tìm lệnh" placeholder="Tìm mã hoặc tên lệnh…" value={search} maxLength={100}
          onChange={e=>{setSearch(e.target.value);if(page!==1)changePage(1)}}/></div>}>
        <DataState {...results} retry={()=>refresh(v=>v+1)}>
          <div className="service-desk-table"><table>
            <thead><tr><th>Lệnh công việc</th><th>Lịch dự kiến</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>{results.data?.items.map(row=>{
              const to='/app/work-orders/'+row.id;
              return <tr key={String(row.id)}>
                <td><Link className="ws-text-link" to={to}>{value(row.workOrderNo)}</Link><strong>{value(row.title)}</strong></td>
                <td>{row.scheduledStart?formatDate(row.scheduledStart,true):'Chưa có lịch'}</td>
                <td><Badge status={row.status}/></td>
                <td><Link className="desk-eye" title="Xem chi tiết" aria-label={'Xem lệnh '+row.workOrderNo} to={to}><Eye size={16}/></Link></td>
              </tr>
            })}
            {!results.data?.items.length && <tr><td colSpan={4} className="service-desk-empty">Không có lệnh phù hợp.</td></tr>}
            </tbody>
          </table></div>
          {results.data && <DirectoryPagination page={page} total={results.data.total} label="lệnh" onChange={changePage}/>}
        </DataState>
      </ServiceCard>
    </DeskNavigation>
  </div>
}
