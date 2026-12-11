import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { StatusBadge } from '../components/Badges'
import { ServiceCard, ServiceFacts } from '../features/workspace/ServiceDetailUI'
import TableToolbar from '../features/workspace/TableToolbar'
import { roleNames, type WorkspaceRole } from '../features/workspace/role-workspace'
import type { Page } from '../types/domain'
import { AccountIdentity, Screen, State } from './administration-ui'
import { DirectoryPagination } from './registration-shared'
import { InvitationDelivery, type TenantAdmin } from './TenantProvisioning'
import { useDirectory } from './registration-data'
import './live-administration.css'
import './equipment-registration.css'
import './platform-tenant-directory.css'

type PlatformUser = TenantAdmin & {
  userType: string
  roles: string[]
  customerId: string | null
  membershipStatus: string | null
}
type Customer = {
  id: string
  code: string
  name: string
  status: string
  email: string | null
  phone: string | null
  address: string | null
}
type Filters = { q: string; status: string; role: string }
const emptyFilters: Filters = { q: '', status: '', role: '' }
const staffRoles: WorkspaceRole[] = ['TENANT_ADMIN', 'SERVICE_MANAGER', 'DISPATCHER', 'INVENTORY_STAFF', 'TECHNICIAN']
const customerPath = (tenantId: string, customerId: string) =>
  `/admin/tenants/${encodeURIComponent(tenantId)}/customers/${encodeURIComponent(customerId)}`

function DirectoryFilters({ customers, staff, filters, apply }: {
  customers?: boolean
  staff?: boolean
  filters: Filters
  apply: (filters: Filters) => void
}) {
  return <TableToolbar query={filters.q} onQuery={q => apply({ ...filters, q })}
    placeholder={customers ? 'Tên hoặc mã khách hàng...' : 'Họ tên hoặc email...'} onReset={() => apply(emptyFilters)}>
    {staff && <label><span>Vai trò</span>
      <select value={filters.role} onChange={event => apply({ ...filters, role: event.target.value })}>
        <option value="">Tất cả vai trò</option>
        {staffRoles.map(role => <option key={role} value={role}>{roleNames[role]}</option>)}
      </select>
    </label>}
    <label><span>Trạng thái</span>
      <select value={filters.status} onChange={event => apply({ ...filters, status: event.target.value })}>
        <option value="">Tất cả trạng thái</option>
        {!customers && <option value="INVITED">Đang mời / chờ kích hoạt</option>}
        <option value="ACTIVE">{customers ? 'Hoạt động' : 'Đã tham gia / hoạt động'}</option>
        {customers ? <option value="INACTIVE">Ngừng hoạt động</option> : <>
          <option value="SUSPENDED">Tạm khóa</option><option value="DISABLED">Vô hiệu hóa</option>
        </>}
      </select>
    </label>
  </TableToolbar>
}

export function PlatformTenantUsers({ tenantId, customerId }: { tenantId: string; customerId?: string }) {
  const [filters, setFilters] = useState(emptyFilters)
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const query = new URLSearchParams({ page: String(page), pageSize: '20', userType: customerId ? 'CUSTOMER' : 'TENANT_STAFF' })
  Object.entries(filters).forEach(([key, value]) => { if (value) query.set(key, value) })
  if (customerId) query.set('customerId', customerId)
  const data = useDirectory<Page<PlatformUser>>('identity', `/platform/tenants/${tenantId}/users?${query}`, revision)
  const reload = () => setRevision(value => value + 1)
  return <ServiceCard title={customerId ? 'Thành viên của khách hàng' : 'Thành viên trong doanh nghiệp'} flushBody>
    <div className="registration-directory platform-directory">
    <DirectoryFilters staff={!customerId} filters={filters} apply={value => { setFilters(value); setPage(1) }} />
    {(data.loading || data.error) && <div className="ws-card-body"><State {...data} retry={reload} /></div>}
    {data.value && <>
      <div className="registration-directory__table platform-directory-table" role="region" aria-label="Bảng thành viên" tabIndex={0}><table className="ws-table">
        <thead><tr><th scope="col">Thành viên</th><th scope="col">Vai trò</th><th scope="col">Trạng thái</th><th scope="col">Lời mời / kích hoạt</th></tr></thead>
        <tbody>{data.value.items.map(user => <tr key={user.id}>
          <td data-label="Thành viên"><AccountIdentity name={user.fullName} email={user.email}>{user.phone && <small>{user.phone}</small>}</AccountIdentity></td>
          <td data-label="Vai trò"><div className="admin-row-content">
            <span>{user.roles.map(role => roleNames[role as WorkspaceRole] ?? role).join(', ') || 'Chưa gán vai trò'}</span>
            {user.membershipStatus === 'INACTIVE' && <small>Liên kết khách hàng đã ngừng hoạt động</small>}
          </div></td>
          <td data-label="Trạng thái"><StatusBadge status={user.status} /></td>
          <td data-label="Lời mời / kích hoạt"><div className="admin-row-content">{user.status === 'INVITED' ? <>
            <span>Đang mời · chờ kích hoạt</span>
            <InvitationDelivery account={user} />
            {user.invitation && <small>Hạn kích hoạt: {new Date(user.invitation.expiresAt).toLocaleString('vi-VN')}</small>}
          </> : <>
            <span>{user.status === 'DISABLED' && !user.activatedAt ? 'Đã vô hiệu hóa' : 'Đã tham gia'}</span>
            {user.activatedAt && <small>Kích hoạt: {new Date(user.activatedAt).toLocaleString('vi-VN')}</small>}
          </>}</div></td>
        </tr>)}</tbody>
      </table></div>
      {data.value.total === 0 && <p className="registration-directory__empty">Không tìm thấy thành viên phù hợp.</p>}
      <DirectoryPagination page={page} total={data.value.total} label="thành viên" onChange={setPage} />
    </>}
    </div>
  </ServiceCard>
}

export function PlatformTenantCustomers({ tenantId }: { tenantId: string }) {
  const [filters, setFilters] = useState(emptyFilters)
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const query = new URLSearchParams({ page: String(page), pageSize: '20' })
  if (filters.q) query.set('q', filters.q)
  if (filters.status) query.set('status', filters.status)
  const data = useDirectory<Page<Customer>>('organization', `/tenants/${tenantId}/customers?${query}`, revision)
  const reload = () => setRevision(value => value + 1)
  return <ServiceCard title="Khách hàng của doanh nghiệp" flushBody>
    <div className="registration-directory platform-directory">
    <DirectoryFilters customers filters={filters} apply={value => { setFilters(value); setPage(1) }} />
    {(data.loading || data.error) && <div className="ws-card-body"><State {...data} retry={reload} /></div>}
    {data.value && <>
      <div className="registration-directory__table platform-directory-table" role="region" aria-label="Bảng khách hàng của doanh nghiệp" tabIndex={0}><table className="ws-table">
        <thead><tr><th scope="col">Khách hàng</th><th scope="col">Mã khách hàng</th><th scope="col">Liên hệ</th><th scope="col">Trạng thái</th></tr></thead>
        <tbody>{data.value.items.map(customer => <tr key={customer.id}>
          <td data-label="Khách hàng"><Link className="ws-text-link" to={customerPath(tenantId, customer.id)}>{customer.name}</Link></td>
          <td data-label="Mã khách hàng">{customer.code}</td>
          <td data-label="Liên hệ"><div className="admin-row-content"><span>{customer.email ?? '—'}</span><small>{customer.phone}</small></div></td>
          <td data-label="Trạng thái"><StatusBadge status={customer.status} /></td>
        </tr>)}</tbody>
      </table></div>
      {data.value.total === 0 && <p className="registration-directory__empty">Không tìm thấy khách hàng phù hợp.</p>}
      <DirectoryPagination page={page} total={data.value.total} label="khách hàng" onChange={setPage} />
    </>}
    </div>
  </ServiceCard>
}

export function PlatformCustomerDetailPage() {
  const { tenantId, customerId } = useParams()
  const [revision, setRevision] = useState(0)
  const customer = useDirectory<Customer>('organization', tenantId && customerId ? `/tenants/${tenantId}/customers/${customerId}` : null, revision)
  return <Screen title={customer.value?.name ?? 'Chi tiết khách hàng'}
    back={{ to: `/admin/tenants/${tenantId}#section=customers`, label: 'Về khách hàng của doanh nghiệp' }}>
    <State {...customer} retry={() => setRevision(value => value + 1)} />
    {customer.value && tenantId && customerId && <>
      <ServiceCard title="Thông tin khách hàng" actions={<StatusBadge status={customer.value.status} />}>
        <ServiceFacts items={[
          { label: 'Mã khách hàng', value: customer.value.code },
          { label: 'Email', value: customer.value.email ?? '—' },
          { label: 'Điện thoại', value: customer.value.phone ?? '—' },
          { label: 'Địa chỉ', value: customer.value.address ?? '—' },
        ]} />
      </ServiceCard>
      <PlatformTenantUsers key={`${tenantId}:${customerId}`} tenantId={tenantId} customerId={customerId} />
    </>}
  </Screen>
}
