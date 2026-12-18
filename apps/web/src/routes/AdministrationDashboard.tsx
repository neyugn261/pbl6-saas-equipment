import { SubscriptionUpgradeNotice, PlatformUpgradeQueue } from '../features/platform/SubscriptionUpgrade';
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, Building2, CalendarClock, ClipboardList, Mail, Plus, UserRoundPlus, Users, Warehouse, Wrench, type LucideIcon } from 'lucide-react'
import { api, getViewKey } from '../api/client'
import { getSessionGeneration } from '../auth/session'
import { StaffBranchAssignment } from '../features/workspace/BranchManagement'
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

export function TenantAdministrationDashboard() {
  const [query] = useSearchParams()
  const [revision, refresh] = useState(0)
  const [editing, edit] = useState<Staff | null>(null)
  const queue = query.get('queue') === 'staff' ? 'staff' : 'customers'
  const pendingRestocks = useDirectory<{code:string;warehouseId:string;warehouse:{name:string}}[]>('inventory','/restocks/pending',revision)
  const customers = useAdminQueue(customerWork, revision)
  const staff = useAdminQueue(unassignedStaff, revision)
  const requests = useDirectory<Page<unknown>>('requestsLive', '/service-requests?unallocated=true&pageSize=1', revision)
  const orders = useDirectory<Page<unknown>>('workorders', '/work-orders?unallocated=true&pageSize=1', revision)
  const reload = () => refresh(value => value + 1)
  return <Screen title="Bàn làm việc quản trị doanh nghiệp" actions={
    <Link className="ws-button ws-button--secondary" to="/app/inventory/warehouses"><Warehouse size={16} /> Quản lý kho</Link>
  }>
    <SubscriptionUpgradeNotice />
    <nav className="admin-queues" aria-label="Việc quản trị doanh nghiệp">
      <QueueLink to="/app/dashboard?queue=customers" label="Khách cần tài khoản" total={customers.value?.length} icon={UserRoundPlus} selected={queue === 'customers'} />
      <QueueLink to="/app/dashboard?queue=staff" label="Nhân viên chưa gán chi nhánh" total={staff.value?.length} icon={Users} selected={queue === 'staff'} />
      <QueueLink to="/app/organization/service-branches" label="Yêu cầu cần phân bổ" total={requests.value?.total} icon={ClipboardList} />
      <QueueLink to="/app/organization/service-branches?queue=orders" label="Lệnh cần phân bổ" total={orders.value?.total} icon={Wrench} />
    </nav>
    {pendingRestocks.error && <State {...pendingRestocks} retry={reload} />}
    {!!pendingRestocks.value?.length && <ServiceCard title={`Đề xuất bổ sung phụ tùng chờ duyệt (${pendingRestocks.value.length})`}>
      <ul className="admin-work-list">{pendingRestocks.value.map(r=><li key={r.code}>
        <Link className="ws-text-link" to={`/app/inventory/warehouses/${r.warehouseId}?tab=restock&code=${r.code}`}>{r.code} · {r.warehouse.name}</Link>
      </li>)}</ul>
    </ServiceCard>}
    {requests.error && <State {...requests} retry={reload} />}
    {orders.error && <State {...orders} retry={reload} />}
    <ServiceCard title={queue === 'customers' ? 'Khách cần tài khoản đại diện' : 'Nhân viên chưa gán chi nhánh'}>
      {queue === 'customers' ? <>
        <State {...customers} retry={reload} />
        {customers.value && (
          customers.value.length ? <ul className="admin-work-list">
            {customers.value.map(row => <li key={row.customer.id}>
              <div className="admin-row-content">
                <Link className="ws-text-link" to={`/app/organization/customers/${row.customer.id}/representative`}>{row.customer.name}</Link>
                <small>{row.customer.code} · {row.count} hồ sơ thiết bị</small>
              </div>
              <span className="admin-row-meta">{row.representatives.some(member => member.status === 'INVITED') ? 'Chờ kích hoạt' : 'Cần mời đại diện'}</span>
            </li>)}
          </ul> : <p>Không có khách hàng cần cấp tài khoản.</p>
        )}
      </> : <>
        <State {...staff} retry={reload} />
        {staff.value && (
          staff.value.length ? <ul className="admin-work-list">
            {staff.value.map(row => <li key={row.id}>
              <div className="admin-row-content"><strong>{row.fullName}</strong><small>{row.email}</small></div>
              <button type="button" className="ws-button ws-button--secondary" aria-expanded={editing?.id === row.id}
                onClick={() => edit(editing?.id === row.id ? null : row)}>
                {editing?.id === row.id ? 'Đóng' : 'Gán chi nhánh'}
              </button>
              {editing?.id === row.id && <div className="admin-row-expanded"><StaffBranchAssignment
                userId={row.id} technician={row.roles.includes('TECHNICIAN')} /></div>}
            </li>)}
          </ul> : <p>Tất cả nhân viên vận hành đã được gán chi nhánh.</p>
        )}
      </>}
    </ServiceCard>
  </Screen>
}
