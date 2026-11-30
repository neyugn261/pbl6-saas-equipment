import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { StatusBadge } from '../components/Badges'
import { ServiceCard } from '../features/workspace/ServiceDetailUI'
import { AccountIdentity, Feedback, Field, Screen, State } from './administration-ui'
import { useMutation, values } from './administration-form'
import { useDirectory } from './registration-data'
import { ActivationLink, type AccountInvitation, type TenantAdmin } from './TenantProvisioning'

type Contact = { id: string; fullName?: string; name?: string; phone?: string; email?: string }
export type RepresentativeReadiness = {
  ready: boolean
  customer: { id: string; code: string; name: string; status: string }
  representatives: TenantAdmin[]
}

export default function CustomerRepresentative() {
  const { id } = useParams()
  const [search] = useSearchParams()
  return <RepresentativeForm key={id} customerId={id!} contactId={search.get('contactId')} />
}

function RepresentativeForm({ customerId, contactId }: { customerId: string; contactId: string | null }) {
  const action = useMutation()
  const [revision, refresh] = useState(0)
  const [chosen, choose] = useState<string | null>(null)
  const [invite, setInvite] = useState<AccountInvitation | null>(null)
  const base = `/customers/${customerId}`
  const readiness = useDirectory<RepresentativeReadiness>('organization', `${base}/representatives`, revision)
  const contacts = useDirectory<Contact[]>('organization', `${base}/contacts`)
  const selected = contacts.value?.find(row => row.id === (chosen ?? contactId))
  const name = selected?.fullName ?? selected?.name
  const customer = readiness.value?.customer
  const reload = () => refresh(value => value + 1)

  async function link(account: AccountInvitation) {
    try {
      await api.organization(`${base}/representatives`, { method: 'POST', body: { userId: account.user.id } })
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'USER_LINKED_TO_OTHER_CUSTOMER')
        throw new Error('Email này thuộc tài khoản của khách khác. Hãy chọn đúng người đại diện.', { cause })
      throw new Error('Đã xác định tài khoản nhưng chưa xác nhận liên kết. Hãy gắn lại tài khoản.', { cause })
    }
    reload()
    action.setMessage('Đã gắn tài khoản đại diện với khách hàng.')
  }

  const representatives = readiness.value?.representatives ?? []
  const ready = readiness.value?.ready
  const canInvite = customer?.status === 'ACTIVE' && !ready

  return (
    <Screen title="Tài khoản đại diện khách hàng" back={{ to: '/app/dashboard?queue=customers', label: 'Về danh sách khách cần tài khoản' }}>
      <div className="admin-stack admin-provisioning">
        <State {...readiness} retry={reload} />
        <Feedback action={action} />
        {customer && (
          <>
            <ServiceCard title={customer.name} description={customer.code} actions={
              <StatusBadge status={ready ? 'ACTIVE' : 'NEW'} label={ready ? 'Có thể xác nhận bàn giao' : 'Chưa sẵn sàng bàn giao'} />
            }>
              {representatives.length ? (
                <ul className="admin-work-list admin-account-list">
                  {representatives.map(account => (
                    <li key={account.id}>
                      <AccountIdentity name={account.fullName} email={account.email} />
                      <div className="admin-account-status"><StatusBadge status={account.status} /></div>
                      <div className="ws-actions admin-account-actions">
                        {account.status === 'INVITED' && canInvite && (
                          <button type="button" className="ws-button ws-button--secondary" disabled={action.busy} onClick={() => void action.run(async () => {
                            const result = await api.identity<AccountInvitation>(`/users/customer-representative/${account.id}/resend`, {
                              method: 'POST', body: { fullName: account.fullName, email: account.email },
                            })
                            setInvite(result)
                            action.setMessage('Đã tạo lại lời mời kích hoạt.')
                          })}>Gửi lại lời mời</button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : <p className="admin-row-meta">Chưa có tài khoản đại diện.</p>}
              {invite && <div className="admin-form-inset">
                {representatives.some(row => row.id === invite.user.id)
                  ? <ActivationLink token={invite.activationToken} />
                  : <button type="button" className="ws-button ws-button--secondary" disabled={action.busy}
                      onClick={() => void action.run(() => link(invite))}>Gắn lại tài khoản {invite.user.email}</button>}
              </div>}
            </ServiceCard>
            {canInvite && (
              <ServiceCard title="Thêm tài khoản đại diện">
                <State {...contacts} />
                <form key={selected?.id ?? 'manual'} className="live-form admin-form" onSubmit={event => {
                  event.preventDefault()
                  const { fullName, email, phone } = values(event)
                  void action.run(async () => {
                    setInvite(null)
                    const result = await api.identity<AccountInvitation>('/users/customer-representative', {
                      method: 'POST', body: { fullName, email, ...(phone ? { phone } : {}) },
                    })
                    setInvite(result)
                    await link(result)
                  })
                }}>
                  <fieldset disabled={action.busy} className="ws-form-grid">
                    <label className="ws-full">
                      Người liên hệ
                      <select value={selected?.id ?? ''} onChange={event => choose(event.target.value)}>
                        <option value="">Nhập thông tin đại diện</option>
                        {contacts.value?.map(row => <option key={row.id} value={row.id}>
                          {row.fullName ?? row.name}{row.email ? ` · ${row.email}` : ' · Thiếu email'}
                        </option>)}
                      </select>
                    </label>
                    <Field name="fullName" label="Họ tên người có quyền nhận bàn giao" value={name} max={150} required />
                    <Field name="email" label="Email nhận lời mời" value={selected?.email} type="email" max={255} required />
                    <Field name="phone" label="Điện thoại" value={selected?.phone} type="tel" max={30} />
                  </fieldset>
                  <div className="ws-form-actions admin-form-actions">
                    <button type="submit" className="ws-button" disabled={action.busy}>
                      {action.busy ? 'Đang lưu…' : 'Mời và gắn tài khoản'}
                    </button>
                  </div>
                </form>
              </ServiceCard>
            )}
          </>
        )}
      </div>
    </Screen>
  )
}
