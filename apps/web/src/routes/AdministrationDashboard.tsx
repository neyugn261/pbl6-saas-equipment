import { SubscriptionUpgradeNotice, PlatformUpgradeQueue } from '../features/platform/SubscriptionUpgrade';
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, Building2, CalendarClock, ClipboardList, Mail, Plus, UserRoundPlus, Users, Warehouse, type LucideIcon } from 'lucide-react'
import { api, getViewKey } from '../api/client'
import { getSessionGeneration } from '../auth/session'
import { PageTitle } from "../components/PageTitle"
import { StatusBadge } from "../components/Badges"
import { DeskNavigation } from "../features/workspace/DeskNavigation"
import { closedCaseStatuses } from "../features/workspace/service-detail-data"
import { Allocation, type CaseRow, StaffBranchAssignment } from '../features/workspace/BranchManagement'
import { ServiceCard } from '../features/workspace/ServiceDetailUI'
import type { Page } from '../types/domain'
import { Pager, Screen, State } from './administration-ui'
import { errorText, useDirectory } from './registration-data'
import { ContractRows } from './TenantContracts'
import { contractStatuses, type TenantContract } from './tenant-contract-data'
import { AdminAccountRows, type TenantAdmin } from './TenantProvisioning'
import { PlatformMetrics } from '../features/platform/PlatformPages'
import type { ImportedCustomerAccounts, RepresentativeReadiness } from './CustomerRepresentative'

const pageQuery = (page: number) => `page=${page}&pageSize=20`

function QueueLink({ to, label, total, icon: Icon, selected }: {
  to: string; label: string; total?: number; icon: LucideIcon; selected?: boolean
}) {
  return <Link className="ws-stat admin-queue-link" to={to} aria-current={selected ? 'page' : undefined}>
    <span className="ws-stat-top">
      <span>{label}</span><span className="ws-stat-icon"><Icon size={17} aria-hidden="true" /></span>
    </span>
    <span className="admin-queue-value"><strong>{total ?? '—'}</strong><ArrowRight size={16} aria-hidden="true" /></span>
  </Link>
}

export function PlatformAdministrationDashboard() {
  const [query, setQuery] = useSearchParams()
  const [revision, refresh] = useState(0)
  const q = query.get('queue')
  const queue = q === 'contracts' || q === 'invitations' ? q : 'activation'
  const requestedPage = Number(query.get('page'))
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1
  const input = query.get('status')
  const status = input && Object.hasOwn(contractStatuses, input) ? input : 'EXPIRING'
  const activation = useDirectory<Page<{ tenantId: string; code: string }>>(
    'identity', `/platform/provisioning/awaiting-activation?${pageQuery(queue === 'activation' ? page : 1)}`, revision,
  )
  const invitations = useDirectory<Page<TenantAdmin>>(
    'identity', `/platform/provisioning/invitations?${pageQuery(queue === 'invitations' ? page : 1)}`, revision,
  )
  const expiry = useDirectory<Page<TenantContract>>('organization', '/tenant-contracts?pageSize=1&status=EXPIRING', revision)
  const requests = useDirectory<Page<{id:string;reference:string;legalName:string;status:string}>>('organization','/platform/subscription-requests/attention?page=1&pageSize=5',revision)
  const contracts = useDirectory<Page<TenantContract>>(
    'organization', queue === 'contracts' ? `/tenant-contracts?${pageQuery(page)}&status=${status}` : null, revision,
  )
  const selected = queue === 'contracts' ? contracts : queue === 'invitations' ? invitations : activation
  const reload = () => refresh(value => value + 1)
  return <Screen title="Tổng quan nền tảng" actions={
    <Link className="ws-button" to="/admin/tenants/new"><Plus size={16} /> Thêm doanh nghiệp</Link>
  }>
    <PlatformMetrics />
    <PlatformUpgradeQueue />
    <ServiceCard title="Đăng ký cần tiếp nhận / xác minh" actions={<Link className="ws-text-link" to="/admin/registration-requests">Xem toàn bộ {requests.value ? `(${requests.value.total})` : ''} →</Link>}>
      <State {...requests} retry={reload}/>{requests.value&&(requests.value.items.length?<ul className="admin-work-list">{requests.value.items.map(row=><li key={row.id}><div><Link to={`/admin/registration-requests/${row.id}`}>{row.legalName}</Link><small>{row.reference}</small></div><span className="platform-state">{row.status==='PENDING'?'Chờ tiếp nhận':'Đang xác minh'}</span></li>)}</ul>:<p>Không có đăng ký đang chờ xử lý.</p>)}
    </ServiceCard>
    <nav className="admin-queues admin-queues--platform" aria-label="Việc quản trị nền tảng">
      <QueueLink to="/admin?queue=activation" label="Doanh nghiệp chờ kích hoạt" total={activation.value?.total} icon={Building2} selected={queue === 'activation'} />
      <QueueLink to="/admin?queue=contracts&status=EXPIRING" label="Hợp đồng sắp hết hạn" total={expiry.value?.total} icon={CalendarClock} selected={queue === 'contracts' && status === 'EXPIRING'} />
      <QueueLink to="/admin?queue=invitations" label="Lời mời chưa kích hoạt" total={invitations.value?.total} icon={Mail} selected={queue === 'invitations'} />
    </nav>
    <ServiceCard title={queue === 'activation' ? 'Doanh nghiệp chờ kích hoạt' : queue === 'invitations' ? 'Lời mời chưa kích hoạt' : 'Hợp đồng sử dụng PBL6'}
      flushBody={queue === 'contracts'}
      actions={queue === 'contracts' && <div className="admin-filter">
        <select aria-label="Trạng thái hợp đồng" value={status} onChange={e => setQuery({ queue, status: e.target.value })}>
          {Object.entries(contractStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>}>
      {queue === 'contracts' ? ((selected.loading || selected.error) && <div className="contract-panel-inset"><State {...selected} retry={reload} /></div>)
        : <State {...selected} retry={reload} />}
      {queue === 'activation' && activation.value && (
        activation.value.items.length ? <ul className="admin-work-list">
          {activation.value.items.map(row => <li key={row.tenantId}>
            <Link className="ws-text-link" to={`/admin/tenants/${row.tenantId}#section=admins`}>{row.code} <ArrowRight size={14} aria-hidden="true" /></Link>
          </li>)}
        </ul> : <p>Không có doanh nghiệp chờ kích hoạt.</p>
      )}
      {queue === 'invitations' && invitations.value && <AdminAccountRows rows={invitations.value.items} />}
      {queue === 'contracts' && contracts.value && <ContractRows rows={contracts.value.items} showTenant />}
      {selected.value && (page > 1 || selected.value.total > 20) &&
        <Pager page={page} total={selected.value.total} change={value => setQuery({ queue, status, page: String(value) })} />}
    </ServiceCard>
  </Screen>
}

type Handover = { customerId: string; expiresAt: string }
type Staff = { id: string; fullName: string; email: string; status: string; roles: string[] }
type CustomerWork = RepresentativeReadiness & { count: number }
const operationalRoles = ['SERVICE_MANAGER', 'DISPATCHER', 'TECHNICIAN', 'INVENTORY_STAFF']

async function readAll<T>(read: (page: number) => Promise<Page<T>>, active: () => boolean) {
  const rows: T[] = []
  for (let page = 1; active(); page += 1) {
    const result = await read(page)
    rows.push(...result.items)
    if (page * result.pageSize >= result.total || !result.items.length) break
  }
  return rows
}

async function customerWork(active: () => boolean) {
  const [all, imported] = await Promise.all([
    readAll(page => api.assetM2<Page<Handover>>(
      `/equipment-handovers?status=PENDING_CUSTOMER_CONFIRMATION&page=${page}&pageSize=100`,
    ), active),
    api.assetM2<ImportedCustomerAccounts>('/seller-intake?state=ACCOUNT_CANDIDATES&pageSize=1'),
  ])
  const grouped = new Map<string, number>()
  for (const row of all) {
    if (Date.parse(row.expiresAt) > Date.now())
      grouped.set(row.customerId, (grouped.get(row.customerId) ?? 0) + 1)
  }
  for (const task of imported.accountTasks) grouped.set(task.customerId, Math.max(grouped.get(task.customerId) ?? 0, task.count))
  const work: CustomerWork[] = []
  const groups = [...grouped]
  for (let index = 0; index < groups.length && active(); index += 6) {
    const ready = await Promise.all(groups.slice(index, index + 6).map(async ([id, count]) => ({
      ...await api.organization<RepresentativeReadiness>(`/customers/${id}/representatives`), count,
    })))
    work.push(...ready.filter(row => row.customer.status === 'ACTIVE' && !row.ready))
  }
  return work.sort((a, b) => a.customer.name.localeCompare(b.customer.name, 'vi'))
}

async function unassignedStaff(active: () => boolean) {
  const [staff, assigned] = await Promise.all([
    readAll(page => api.identity<Page<Staff>>(`/users?userType=TENANT_STAFF&page=${page}&pageSize=100`), active),
    api.organization<{ userId: string }[]>('/staff/primary-assignments'),
  ])
  const branchUsers = new Set(assigned.map(row => row.userId))
  return staff.filter(row => ['ACTIVE', 'INVITED'].includes(row.status) &&
    row.roles.some(role => operationalRoles.includes(role)) && !branchUsers.has(row.id))
}

function useAdminQueue<T>(load: (active: () => boolean) => Promise<T>, revision: number) {
  const generation = getSessionGeneration()
  const view = getViewKey()
  const key = `${generation}:${view}:${revision}`
  const [state, setState] = useState<{ key: string; value: T | null; error: string }>({ key: '-', value: null, error: '' })
  useEffect(() => {
    let mounted = true
    const active = () => mounted && generation === getSessionGeneration() && view === getViewKey()
    load(active).then(
      value => { if (active()) setState({ key, value, error: '' }) },
      error => { if (active()) setState({ key, value: null, error: errorText(error) }) },
    )
    return () => { mounted = false }
  }, [generation, key, load, view])
  return state.key === key
    ? { value: state.value, error: state.error, loading: false }
    : { value: null, error: '', loading: true }
}

const requestQueue = (active: () => boolean) => readAll(page =>
  api.requestsLive<Page<CaseRow>>('/service-requests?unallocated=true&pageSize=100&page='+page), active)
const orderQueue = (active: () => boolean) => readAll(page =>
  api.workorders<Page<CaseRow>>('/work-orders?unallocated=true&pageSize=100&page='+page), active)

export function TenantAdministrationDashboard() {
  const [query, setQuery] = useSearchParams()
  const [revision, refresh] = useState(0)
  const [editing, edit] = useState<Staff | null>(null)
  const [allocation, allocate] = useState<{row: CaseRow; area: 'requestsLive'|'workorders'} | null>(null)
  const [search, find] = useState('')
  const [page, turn] = useState(1)
  const pending = useDirectory<{code:string;warehouseId:string;warehouse:{name:string}}[]>('inventory','/restocks/pending',revision)
  const customers = useAdminQueue(customerWork, revision)
  const staff = useAdminQueue(unassignedStaff, revision)
  const requests = useAdminQueue(requestQueue, revision)
  const orders = useAdminQueue(orderQueue, revision)
  function reload() {
    allocate(null)
    edit(null)
    refresh(v => v+1)
  }
  const cases = (area: 'requestsLive'|'workorders', rows: CaseRow[] | null) =>
    (rows ?? []).filter(row => !row.branchId && !closedCaseStatuses.includes(row.status)).map(row => ({
      key:'allocation', code:row.requestNo || row.workOrderNo || '', name:row.title,
      note:area === 'requestsLive' ? 'Yêu cầu dịch vụ' : 'Lệnh công việc',
      status:'Chưa phân bổ', id:area+row.id,
      action:<button className="ws-text-link" onClick={()=>allocate({area,row})}>Phân bổ</button>
    }))
  const tasks = [
    ...cases('requestsLive',requests.value), ...cases('workorders',orders.value),
    ...(pending.value ?? []).map(row=>({
      key:'restock', id:row.code, code:row.code, name:row.warehouse.name, note:'Bổ sung phụ tùng', status:'Chờ duyệt',
      action:<Link className="ws-text-link" to={'/app/inventory/warehouses/'+row.warehouseId+'?tab=restock&code='+encodeURIComponent(row.code)}>Xem phiếu</Link>
    })),
    ...(customers.value ?? []).map(row=>({
      key:'customers', id:row.customer.id, code:row.customer.code, name:row.customer.name, note:row.count+' hồ sơ thiết bị',
      status:row.representatives.some(member => member.status === 'INVITED') ? 'Chờ kích hoạt' : 'Cần mời đại diện',
      action:<Link className="ws-text-link" to={'/app/organization/customers/'+row.customer.id+'/representative'}>Đại diện</Link>
    })),
    ...(staff.value ?? []).map(row=>({
      key:'staff',id:row.id,code:row.email,name:row.fullName,note:'Nhân viên',status:'Chưa gán',
      action:<button className="ws-text-link" aria-expanded={editing?.id===row.id} onClick={()=>edit(editing?.id===row.id?null:row)}>Gán chi nhánh</button>
    }))
  ]
  const groups = [
    {key:'allocation', label:'Phân bổ dịch vụ',hint:'Yêu cầu và lệnh',icon:ClipboardList,state:{loading:requests.loading||orders.loading,error:requests.error||orders.error}},
    {key:'restock',label:'Duyệt đề xuất kho',hint:'Phiếu bổ sung phụ tùng',icon:Warehouse,state:pending},
    {key:'customers',label:'Tài khoản đại diện',hint:'Khách cần tài khoản',icon:UserRoundPlus,state:customers},
    {key:'staff',label:'Gán chi nhánh',hint:'Nhân viên chưa gán',icon:Users,state:staff},
  ]
  const selected=groups.find(g=>g.key===query.get('queue'))
  const metrics=groups.map(g=>({...g,unit:'việc',count:tasks.filter(t=>t.key===g.key).length,
    to:'/app/dashboard'+(selected===g?'':'?queue='+g.key)}))
  const results=tasks.filter(t=>(!selected||t.key===selected.key)&&
    [t.code,t.name,t.note,t.status].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const current=Math.min(page,Math.max(1,Math.ceil(results.length/6)))
  const sources=[requests,orders,pending,customers,staff]
  return <div className="ws-page service-desk">
    <header className="page-title-header">
      <PageTitle title="Bàn làm việc" />
      <div className="desk-actions">
        <button className="ws-button ws-button--secondary" onClick={reload}>Làm mới</button>
        <Link className="ws-button" to="/app/organization/users?add=staff"><Plus size={16}/>Thêm nhân viên</Link>
      </div>
    </header>
    <SubscriptionUpgradeNotice />
    {allocation && <Allocation {...allocation} close={()=>allocate(null)} onSaved={reload}/>}
    <DeskNavigation metrics={metrics} active={selected?.key??''} links={[
      ['Quản lý chi nhánh','/app/organization/branches'],['Quản lý người dùng','/app/organization/users'],
      ['Quản lý kho','/app/inventory/warehouses'],['Phân bổ dịch vụ','/app/organization/service-branches']
    ]}>
      <ServiceCard title={selected?.label??'Công việc cần xử lý'} flushBody actions={<div className="desk-actions">
        {selected && <button className="ws-text-link" onClick={()=>setQuery({})}>Xem tất cả</button>}
        <input type="search" value={search} aria-label="Tìm công việc" placeholder="Tìm mã hoặc tên…" onChange={e=>{find(e.target.value);turn(1);edit(null)}}/>
      </div>}>
        {sources.map((source,index)=>source.error && <State key={index} loading={false} error={source.error} retry={reload}/>)}
        {editing && <div className="desk-assignment"><strong>{editing.fullName}</strong>
          <StaffBranchAssignment key={editing.id} userId={editing.id} technician={editing.roles.includes('TECHNICIAN')} onSaved={reload}/>
          <button className="ws-text-link" onClick={()=>edit(null)}>Đóng</button></div>}
        <div className="service-desk-table"><table>
          <thead><tr><th>Công việc</th><th>Thông tin</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
          <tbody>{results.slice((current-1)*6,current*6).map(t=><tr key={t.key+t.id}>
            <td><strong>{t.name}</strong><small>{t.code}</small></td><td>{t.note}</td>
            <td><StatusBadge status={t.key==='restock'?'PENDING':'NEW'} label={t.status}/></td><td>{t.action}</td>
          </tr>)}
          {!results.length && <tr><td colSpan={4} className="service-desk-empty">{sources.some(s=>s.loading)?'Đang tải…':sources.some(s=>s.error)?'Chưa tải đủ dữ liệu.':'Không có công việc phù hợp.'}</td></tr>}
          </tbody></table></div>
        <div className="desk-footer"><span>{results.length} công việc · Trang {current}/{Math.max(1,Math.ceil(results.length/6))}</span>
          <button className="ws-button ws-button--secondary" disabled={current===1} onClick={()=>{edit(null);turn(current-1)}}>Trước</button>
          <button className="ws-button ws-button--secondary" disabled={current*6>=results.length} onClick={()=>{edit(null);turn(current+1)}}>Sau</button></div>
      </ServiceCard>
    </DeskNavigation>
  </div>
}
