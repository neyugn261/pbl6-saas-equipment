import { useEffect, useState } from 'react'
import { api } from '../api/client'
import { getSessionGeneration } from '../auth/session'
import { StaffBranchPicker, type Branch } from '../features/workspace/BranchManagement'
import { roleNames, staffCreationRoles } from '../features/workspace/role-workspace'
import { AdminDialog, Feedback, Field } from './administration-ui'
import { useMutation, values } from './administration-form'
import { ActivationLink, type AccountInvitation } from './TenantProvisioning'

export default function StaffCreateDialog({ close, onCreated, defaultRole, defaultBranchId }: {
  defaultBranchId?: string | null
  defaultRole?: 'INVENTORY_STAFF'
  close: () => void
  onCreated: () => void
}) {
  const [branch, selectBranch] = useState<Branch | null>(null)
  const [invitation, setInvitation] = useState<AccountInvitation | null>(null)
  const [assigned, setAssigned] = useState(false)
  const [role, setRole] = useState<string>(defaultRole ?? '')
  const [loadingBranch, setLoadingBranch] = useState(Boolean(defaultBranchId))
  useEffect(() => {
    if (!defaultBranchId) return
    let active = true
    const generation = getSessionGeneration()
    void api.organization<Branch>(`/branches/${encodeURIComponent(defaultBranchId)}`).then(row => {
      if (active && generation === getSessionGeneration() && row.id === defaultBranchId && row.status === 'ACTIVE') selectBranch(row)
    }, () => { /* The branch picker remains available for manual selection. */ })
      .finally(() => { if (active) setLoadingBranch(false) })
    return () => { active = false }
  }, [defaultBranchId])
  const action = useMutation()
  const branchId = branch?.id
  const branchName = branch?.name

  async function provision(input: Record<string, string>, branchId: string) {
    const generation = getSessionGeneration()
    const account = invitation ?? await api.identity<AccountInvitation>('/users', {
      method: 'POST',
      body: {
        email: input.email,
        fullName: input.fullName,
        userType: 'TENANT_STAFF',
        roles: [input.role],
      },
    })
    if (generation !== getSessionGeneration()) return
    if (!invitation) {
      setInvitation(account)
      onCreated()
    }
    await api.organization(`/branches/${branchId}/users`, {
      method: 'POST',
      body: { userId: account.user.id, isPrimary: true },
    })
    if (generation === getSessionGeneration()) {
      setAssigned(true)
    }
  }

  return (
    <AdminDialog title={assigned ? 'Đã thêm nhân viên' : 'Thêm nhân viên'} close={close} busy={action.busy}>
      {assigned && invitation ? (
        <div className="admin-stack">
          <p className="admin-dialog-context" role="status">
            <strong>{invitation.user.email}</strong> đang chờ kích hoạt.
            Cơ sở <strong>{branchName}</strong>.
          </p>
          <ActivationLink token={invitation.activationToken} />
          {role === 'INVENTORY_STAFF' && (
            <p className="admin-dialog-context">Sau khi nhân viên kích hoạt tài khoản, vào danh sách kho và chọn “Phân công thủ kho” hoặc “Thay đổi thủ kho” tại kho của cơ sở này.</p>
          )}
          <div className="ws-form-actions admin-form-actions">
            <button type="button" className="ws-button" disabled={action.busy} onClick={close}>Xong</button>
          </div>
        </div>
      ) : (
        <form className="live-form admin-form" onSubmit={event => {
          event.preventDefault()
          if (!branchId) return
          const input = values(event)
          if (!invitation && (!input.fullName || !staffCreationRoles.some(role => role === input.role))) return
          void action.run(() => provision(input, branchId))
        }}>
          <Feedback action={action} />
          {invitation && <p className="admin-dialog-context" role="status">
            Đã tạo tài khoản <strong>{invitation.user.email}</strong>. Hãy hoàn tất gán cơ sở chính ở dưới. Bạn cũng có thể gán cơ sở từ danh sách nhân sự.
          </p>}
          <fieldset disabled={action.busy || Boolean(invitation)} className="ws-form-grid">
            <Field name="fullName" label="Họ tên" required max={150} />
            <Field name="email" label="Email nhận lời mời" type="email" required max={255} />
            <label className="ws-full">
              <span>Vai trò <span className="admin-required" aria-hidden="true">*</span></span>
              <select name="role" value={role} onChange={event => setRole(event.target.value)} required>
                <option value="" disabled>Chọn vai trò</option>
                {staffCreationRoles.map(role => <option value={role} key={role}>{roleNames[role]}</option>)}
              </select>
            </label>
          </fieldset>
          <fieldset disabled={action.busy}>
            {loadingBranch ? <p role="status">Đang tải cơ sở…</p> :
              <StaffBranchPicker selected={branch} onSelect={selectBranch} disabled={action.busy} />}
          </fieldset>
          <div className="ws-form-actions admin-form-actions">
            <button type="button" className="ws-button ws-button--secondary" disabled={action.busy} onClick={close}>
              {invitation ? 'Về danh sách' : 'Hủy'}
            </button>
            <button type="submit" className="ws-button" disabled={!branchId || action.busy}>
              {action.busy ? 'Đang lưu…' : invitation ? 'Gán cơ sở' : 'Thêm nhân viên'}
            </button>
          </div>
        </form>
      )}
    </AdminDialog>
  )
}
