import { useState } from 'react'
import { Link } from 'react-router-dom'
import { KeyRound, MailPlus } from 'lucide-react'
import { api } from '../api/client'
import { StatusBadge } from '../components/Badges'
import { ServiceCard } from '../features/workspace/ServiceDetailUI'
import type { Page } from '../types/domain'
import { AccountIdentity, AdminDialog, Feedback, Field, Pager, State } from './administration-ui'
import { useMutation, values } from './administration-form'
import { useDirectory } from './registration-data'

export type TenantAdmin = {
  id: string
  tenantId: string
  email: string
  fullName: string
  phone: string | null
  status: string
  activatedAt?: string | null
  roles?:string[]
  invitation?: {
    createdAt?:string
    expiresAt: string
    usedAt: string | null
    activationDelivery?: { status: string; lastError: string | null; sentAt?: string | null } | null
  } | null
}
export type AccountInvitation = { user: TenantAdmin; activationToken?: string }

function invitationStatus(admin: TenantAdmin) {
  if (admin.status !== 'INVITED') return null
  const invitation = admin.invitation
  if (!invitation) return 'Chờ kích hoạt'
  if (invitationHasEnded(invitation))
    return 'Lời mời hết hiệu lực'
  const delivery = invitationDeliveryStatus(admin)
  return delivery === 'Đã gửi email' ? `${delivery} · chờ kích hoạt` : delivery
}

function invitationHasEnded(invitation: NonNullable<TenantAdmin['invitation']>) {
  return Boolean(invitation.usedAt) || new Date(invitation.expiresAt).getTime() <= Date.now()
}

function invitationDeliveryStatus(account: TenantAdmin) {
  const delivery = account.invitation?.activationDelivery
  if (delivery?.status === 'SENT') return 'Đã gửi email'
  if (delivery?.status === 'EXPIRED') return delivery.lastError ? 'Email gửi thất bại' : 'Đã dừng gửi email'
  if (delivery?.lastError) return 'Gửi email lỗi · hệ thống sẽ thử lại'
  if (delivery?.status === 'PENDING') return 'Đang chờ gửi email'
  return 'Chưa có bản ghi gửi email'
}

export function InvitationDelivery({ account }: { account: TenantAdmin }) {
  const sentAt = account.invitation?.activationDelivery?.sentAt
  return <>
    <span>{invitationDeliveryStatus(account)}</span>
    {account.invitation?.activationDelivery?.lastError&&<small>Chưa chuyển được email. Kiểm tra địa chỉ người nhận và thử gửi lại khi hết thời gian chờ.</small>}
    {sentAt && <small>{new Date(sentAt).toLocaleDateString('vi-VN')}</small>}
  </>
}

export function InvitationExpiry({ account }: { account: TenantAdmin }) {
  return account.status === 'INVITED' && account.invitation && invitationHasEnded(account.invitation)
    ? <small>Lời mời hết hiệu lực</small> : null
}

export function InvitationState({ account }: { account: TenantAdmin }) {
  const invitation = account.invitation
  const expired = !invitation || invitationHasEnded(invitation)
  const failed = !expired && !!invitation.activationDelivery?.lastError
  return <span className="tenant-invitation-status">
    <strong data-warning={expired || failed}>
      {expired ? 'Hết hiệu lực' : failed ? 'Gửi email lỗi' : 'Còn hiệu lực'}
    </strong>
    {invitation && <small>Hạn {new Date(invitation.expiresAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</small>}
  </span>
}

export function ActivationLink({ token }: { token?: string }) {
  return token
    ? <a href={`/activate#token=${encodeURIComponent(token)}`} target="_blank" rel="noreferrer">Mở link kích hoạt (dev/test)</a>
    : null
}

export function AdminAccountRows({ rows }: { rows: TenantAdmin[] }) {
  return rows.length ? <ul className="admin-work-list">
    {rows.map(row => <li key={row.id}>
      <div className="admin-row-content">
        <Link className="ws-text-link" to={`/admin/tenants/${row.tenantId}#section=admins`}>{row.fullName}</Link>
        <small>{row.email}</small>
      </div>
      <span className="admin-row-meta"><StatusBadge status={row.status} />{invitationStatus(row)}</span>
    </li>)}
  </ul> : <p>Không có lời mời đang chờ.</p>
}

export function CancelInvitationDialog({ admin, path, area = 'identity', close, onRemoved }: {
  admin: TenantAdmin
  path: string
  area?: 'identity' | 'organization'
  close: () => void
  onRemoved: () => void
}) {
  const action = useMutation()
  return <AdminDialog title="Hủy lời mời" close={close} busy={action.busy}>
    <div className="admin-stack">
      <p className="admin-dialog-context">
        Hủy lời mời của <strong>{admin.fullName}</strong> ({admin.email})?
        Tài khoản chờ kích hoạt sẽ bị xóa và liên kết đã gửi sẽ hết hiệu lực.
      </p>
      <Feedback action={action} />
      <div className="ws-form-actions admin-form-actions">
        <button type="button" className="ws-button ws-button--secondary" disabled={action.busy} onClick={close}>Giữ lời mời</button>
        <button type="button" className="ws-button" disabled={action.busy} onClick={() => void action.run(async () => {
          await api[area]<void>(path, { method: 'DELETE' })
          onRemoved()
        })}>{action.busy ? 'Đang hủy…' : 'Hủy lời mời'}</button>
      </div>
    </div>
  </AdminDialog>
}

export function PlatformTenantAdmins({ tenantId, enabled }: { tenantId: string; enabled: boolean }) {
  const [page, setPage] = useState(1)
  const [revision, refresh] = useState(0)
  const [result, setResult] = useState<AccountInvitation | null>(null)
  const [inviting, setInviting] = useState(false)
  const [cancelTarget, setCancelTarget] = useState<TenantAdmin | null>(null)
  const action = useMutation()
  const base = `/platform/tenants/${tenantId}/admins`
  const accounts = useDirectory<Page<TenantAdmin>>('identity', `${base}?page=${page}&pageSize=20`, revision)
  const reload = () => refresh(value => value + 1)
  const invite = (body: { fullName: string; email: string; phone?: string | null }, resendId?: string) =>
    action.run(async () => {
      setResult(await api.identity<AccountInvitation>(resendId ? `${base}/${resendId}/resend` : base, {
        method: 'POST',
        body: { fullName: body.fullName, email: body.email, ...(body.phone ? { phone: body.phone } : {}) },
      }))
      setInviting(false)
      action.setMessage(`Đã tạo lời mời cho ${body.email}.`)
      reload()
    })

  return (
    <ServiceCard title="Quản trị viên doanh nghiệp" actions={
      enabled && <button type="button" className="ws-button" aria-haspopup="dialog" disabled={action.busy} onClick={() => setInviting(true)}>
        <MailPlus size={16} aria-hidden="true" /> Mời quản trị viên
      </button>
    }>
      <State {...accounts} retry={reload} />
      {!inviting && <Feedback action={action} />}
      <ActivationLink token={result?.activationToken} />
      {cancelTarget && <CancelInvitationDialog admin={cancelTarget} path={`${base}/${cancelTarget.id}/invitation`}
        close={() => setCancelTarget(null)} onRemoved={() => {
          if (result?.user.id === cancelTarget.id) setResult(null)
          setCancelTarget(null)
          action.setMessage('Đã hủy lời mời.')
          if (page > 1 && accounts.value?.items.length === 1) setPage(page - 1)
          reload()
        }} />}
      {!enabled && <p className="admin-field-hint">Doanh nghiệp phải hoạt động để mời quản trị viên.</p>}
      {inviting && enabled && <AdminDialog title="Mời quản trị viên" close={() => setInviting(false)} busy={action.busy}>
        <form className="live-form admin-form" onSubmit={event => {
          event.preventDefault()
          const { fullName, email, phone } = values(event)
          void invite({ fullName, email, phone })
        }}>
          <Feedback action={action} />
          <fieldset disabled={action.busy}>
            <div className="ws-form-grid">
              <Field className="ws-full" name="fullName" label="Họ tên" example="Nguyễn Minh Anh" required max={150} />
              <Field name="email" label="Email đăng nhập" example="quantri@example.com" type="email" required max={255} />
              <Field name="phone" label="Điện thoại" example="0901 234 567" max={30} />
            </div>
            <div className="ws-form-actions admin-form-actions">
              <button type="button" className="ws-button ws-button--secondary" onClick={() => setInviting(false)}>Hủy</button>
              <button type="submit" className="ws-button">Gửi lời mời</button>
            </div>
          </fieldset>
        </form>
      </AdminDialog>}
      {accounts.value && <>
        {accounts.value.items.length === 0 && <p>Chưa có quản trị viên.</p>}
        <ul className="admin-work-list admin-account-list">
          {accounts.value.items.map(admin => <li key={admin.id}>
            <AccountIdentity name={admin.fullName} email={admin.email}>
              {admin.phone && <small>{admin.phone}</small>}
            </AccountIdentity>
            <div className="admin-account-status">
              <StatusBadge status={admin.status} />
              {admin.status === 'INVITED' && <small>{invitationStatus(admin)}</small>}
              {admin.activatedAt && <small>Kích hoạt {new Date(admin.activatedAt).toLocaleDateString('vi-VN')}</small>}
            </div>
            <div className="ws-actions admin-account-actions">
              {['ACTIVE', 'SUSPENDED'].includes(admin.status) && <button type="button" className="ws-button ws-button--secondary" disabled={action.busy} onClick={() => {
                if (!window.confirm(`${admin.status === 'ACTIVE' ? 'Tạm khóa' : 'Mở khóa'} tài khoản ${admin.fullName}?`)) return
                void action.run(async () => { await api.identity(`${base}/${admin.id}/status`, { method: 'POST', body: { status: admin.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' } }); reload() })
              }}>{admin.status === 'ACTIVE' ? 'Tạm khóa' : 'Mở khóa'}</button>}
              {admin.status === 'INVITED' && <>
                <button type="button" className="ws-button ws-button--secondary" disabled={!enabled || action.busy} onClick={() => void invite(admin, admin.id)}>Gửi lại lời mời</button>
                <button type="button" className="ws-button ws-button--secondary admin-invitation-cancel" aria-haspopup="dialog" disabled={action.busy} onClick={() => setCancelTarget(admin)}>Hủy lời mời</button>
              </>}
              {admin.status === 'ACTIVE' && <button type="button" className="ws-button ws-button--secondary" disabled={!enabled || action.busy} onClick={() => void action.run(async () => {
                await api.identity(`${base}/${admin.id}/password-reissue`, { method: 'POST' })
                action.setMessage(`Đã xếp hàng gửi mật khẩu tạm đến ${admin.email}.`)
              })}><KeyRound size={15} aria-hidden="true" /> Cấp lại mật khẩu</button>}
            </div>
          </li>)}
        </ul>
        {accounts.value.total > 20 && <Pager page={page} total={accounts.value.total} change={setPage} />}
      </>}
    </ServiceCard>
  )
}
