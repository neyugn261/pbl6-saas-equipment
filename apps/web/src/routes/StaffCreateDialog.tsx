import { useState } from 'react'
import { api } from '../api/client'
import { getSessionGeneration } from '../auth/session'
import { StaffBranchPicker, type Branch } from '../features/workspace/BranchManagement'
import { roleNames, staffCreationRoles } from '../features/workspace/role-workspace'
import { AdminDialog, Feedback, Field } from './administration-ui'
import { useMutation, values } from './administration-form'
import { ActivationLink, type AccountInvitation } from './TenantProvisioning'

export default function StaffCreateDialog({ close, onCreated }: { close: () => void; onCreated: () => void }) {
  const [branch, selectBranch] = useState<Branch | null>(null)
  const [invitation, setInvitation] = useState<AccountInvitation | null>(null)
  const [assigned, setAssigned] = useState(false)
  const action = useMutation()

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
    if (generation === getSessionGeneration()) setAssigned(true)
  }

  return (
    <AdminDialog title={assigned ? 'Đã thêm nhân viên' : 'Thêm nhân viên'} close={close} busy={action.busy}>
      {assigned && invitation ? (
        <div className="admin-stack">
          <p className="admin-dialog-context" role="status">
            <strong>{invitation.user.email}</strong> đang chờ kích hoạt.
            Chi nhánh chính là <strong>{branch?.name}</strong>.
          </p>
          <ActivationLink token={invitation.activationToken} />
          <div className="ws-form-actions admin-form-actions">
            <button type="button" className="ws-button" disabled={action.busy} onClick={close}>Xong</button>
          </div>
        </div>
      ) : (
        <form className="live-form admin-form" onSubmit={event => {
          event.preventDefault()
          if (!branch) return
          const input = values(event)
          if (!invitation && (!input.fullName || !staffCreationRoles.some(role => role === input.role))) return
          void action.run(() => provision(input, branch.id))
        }}>
          <Feedback action={action} />
          {invitation && <p className="admin-dialog-context" role="status">
            Đã tạo tài khoản <strong>{invitation.user.email}</strong>. Hãy hoàn tất gán chi nhánh chính ở dưới.
            Bạn cũng có thể gán chi nhánh từ danh sách người dùng.
          </p>}
          <fieldset disabled={action.busy || Boolean(invitation)} className="ws-form-grid">
            <Field name="fullName" label="Họ tên" required max={150} />
            <Field name="email" label="Email nhận lời mời" type="email" required max={255} />
            <label className="ws-full">
              <span>Vai trò <span className="admin-required" aria-hidden="true">*</span></span>
              <select name="role" defaultValue="" required>
                <option value="" disabled>Chọn vai trò</option>
                {staffCreationRoles.map(role => <option value={role} key={role}>{roleNames[role]}</option>)}
              </select>
            </label>
          </fieldset>
          <fieldset disabled={action.busy}>
            <StaffBranchPicker selected={branch} onSelect={selectBranch} disabled={action.busy} />
          </fieldset>
          <div className="ws-form-actions admin-form-actions">
            <button type="button" className="ws-button ws-button--secondary" disabled={action.busy} onClick={close}>
              {invitation ? 'Về danh sách' : 'Hủy'}
            </button>
            <button type="submit" className="ws-button" disabled={!branch || action.busy}>
              {action.busy ? 'Đang lưu…' : invitation ? 'Gán chi nhánh chính' : 'Thêm nhân viên'}
            </button>
          </div>
        </form>
      )}
    </AdminDialog>
  )
}
