import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { StatusBadge } from '../components/Badges'
import { ServiceCard, ServiceFacts } from '../features/workspace/ServiceDetailUI'
import { AccountIdentity, Feedback, Field, Screen, State } from './administration-ui'
import { useMutation, values } from './administration-form'
import { useDirectory } from './registration-data'
import { ActivationLink, type AccountInvitation, type TenantAdmin } from './TenantProvisioning'

type Contact = { id: string; fullName?: string; name?: string; phone?: string; email?: string; isPrimary?: boolean }
export type RepresentativeReadiness = {
  ready: boolean
  customer: { id: string; code: string; name: string; status: string }
  representatives: TenantAdmin[]
}
export type ImportedCustomerAccounts = {
  accountTasks: { customerId: string; count: number; customerAdmin?: { name: string; email: string } }[]
}
export type ImportedRepresentative = { imported: boolean; customerAdmin: { name: string; email: string } | null }

export default function CustomerRepresentative() {
  const { id } = useParams()
  const [search] = useSearchParams()
  return <RepresentativeForm key={id} customerId={id!} contactId={search.get('contactId')} fromImport={search.get('source') === 'import'} />
}

function RepresentativeForm({ customerId, contactId, fromImport }: {
  customerId: string
  contactId: string | null
  fromImport: boolean
}) {
  const action = useMutation()
  const [revision, refresh] = useState(0)
  const [chosen, choose] = useState<string | null>(null)
  const [invite, setInvite] = useState<AccountInvitation | null>(null)
  const base = `/customers/${customerId}`
  const readiness = useDirectory<RepresentativeReadiness>('organization', `${base}/representatives`, revision)
  const canInvite = readiness.value?.customer.status === 'ACTIVE' && !readiness.value.ready
  const accountCandidates = useDirectory<ImportedRepresentative>('assetM2',
    canInvite ? `/seller-intake/customers/${customerId}/representative` : null, revision)
  const imported = accountCandidates.value?.imported
  const contacts = useDirectory<Contact[]>('organization', canInvite ? `${base}/contacts` : null, revision)
  const primaryContact = imported ? contacts.value?.find(row => row.isPrimary && row.name && row.email) : undefined
  const declaredAdmin = accountCandidates.value?.customerAdmin
  const importedAdmin = declaredAdmin ?? (primaryContact?.name && primaryContact.email ? { name: primaryContact.name, email: primaryContact.email } : null)
  const importedPhone = importedAdmin && contacts.value?.find(row =>
    row.email?.trim().toLowerCase() === importedAdmin.email.trim().toLowerCase(),
  )?.phone || undefined
  const selected = contacts.value?.find(row => row.id === (chosen ?? contactId))
  const customer = readiness.value?.customer
  const reload = () => refresh(value => value + 1)

  async function link(account: AccountInvitation) {
    try {
      await api.organization(`${base}/representatives`, { method: 'POST', body: { userId: account.user.id } })
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'USER_LINKED_TO_OTHER_CUSTOMER')
        throw new Error('Email này đã gắn với khách hàng khác. Hãy kiểm tra lại thông tin người đại diện.', { cause })
      throw new Error('Đã xác định tài khoản nhưng chưa xác nhận liên kết. Hãy gắn lại tài khoản.', { cause })
    }
    reload()
    action.setMessage('Đã gắn tài khoản đại diện với khách hàng.')
  }

  const representatives = readiness.value?.representatives ?? []
  const ready = readiness.value?.ready
  const waiting = representatives.some(account => account.status === 'INVITED')

  async function sendInvitation(fullName: string, email: string, phone?: string) {
    setInvite(null)
    const result = await api.identity<AccountInvitation>('/users/customer-representative', {
      method: 'POST', body: { fullName, email, ...(phone ? { phone } : {}) },
    })
    setInvite(result)
    await link(result)
  }

  return (
    <Screen title="Tài khoản đại diện khách hàng" back={{ to: '/app/dashboard?queue=customers', label: 'Về danh sách khách cần tài khoản' }}>
      <div className="admin-stack admin-provisioning">
        <State {...readiness} retry={reload} />
        <Feedback action={action} />
        {customer && (
          <>
            <ServiceCard title={customer.name} description={customer.code} actions={
              <StatusBadge status={ready ? 'ACTIVE' : waiting ? 'INVITED' : 'NEW'}
                label={ready ? 'Đại diện đã kích hoạt' : waiting ? 'Chờ kích hoạt' : 'Cần tài khoản đại diện'} />
            }>
              {representatives.length ? (
                <ul className="admin-work-list admin-account-list">
                  {representatives.map(account => (
                    <li key={account.id}>
                      <AccountIdentity name={account.fullName} email={account.email}>
                        {account.phone && <small>{account.phone}</small>}
                      </AccountIdentity>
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
            {canInvite && <State {...accountCandidates} retry={reload} />}
            {canInvite && accountCandidates.value && (fromImport || imported) && !waiting && (
              <ServiceCard title={declaredAdmin ? 'Người đại diện từ file nhập' : 'Liên hệ bàn giao từ hồ sơ nhập'}>
                {importedAdmin ? <>
                  <ServiceFacts items={[
                    { label: 'Họ tên', value: importedAdmin.name },
                    { label: 'Email nhận lời mời', value: importedAdmin.email },
                    { label: 'Điện thoại', value: importedPhone || 'Chưa ghi nhận' },
                  ]} />
                  <div className="ws-form-actions admin-form-actions">
                    <button type="button" className="ws-button" disabled={action.busy || contacts.loading}
                      onClick={() => void action.run(() => sendInvitation(importedAdmin.name, importedAdmin.email, importedPhone))}>
                      {action.busy ? 'Đang gửi…' : 'Mời và gắn tài khoản'}
                    </button>
                  </div>
                </> : <p className="admin-row-meta">Hồ sơ nhập chưa có họ tên và email người đại diện. Kiểm tra lại thông tin với bên bán trước khi gửi lời mời.</p>}
              </ServiceCard>
            )}
            {canInvite && accountCandidates.value && !fromImport && !imported && (
              <ServiceCard title="Thêm tài khoản đại diện">
                <State {...contacts} retry={reload} />
                <form key={selected?.id ?? 'manual'} className="live-form admin-form" onSubmit={event => {
                  event.preventDefault()
                  const { fullName, email, phone } = values(event)
                  void action.run(() => sendInvitation(fullName, email, phone))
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
                    <Field name="fullName" label="Họ tên người có quyền nhận bàn giao" value={selected?.fullName ?? selected?.name} max={150} required />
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
