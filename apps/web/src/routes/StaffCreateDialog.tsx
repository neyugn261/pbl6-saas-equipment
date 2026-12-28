import { useDirectory } from './registration-data';
import './identity.css';
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { getSessionGeneration } from '../auth/session';
import {
  StaffBranchPicker,
  type Branch,
} from '../features/workspace/BranchManagement';
import {
  roleNames,
  staffCreationRoles,
} from '../features/workspace/role-workspace';
import { AdminDialog, Feedback, Field } from './administration-ui';
import { useMutation, values } from './administration-form';
import { ActivationLink, type AccountInvitation } from './TenantProvisioning';

export default function StaffCreateDialog({
  close,
  onCreated,
  defaultRole,
  defaultBranchId,
}: {
  defaultBranchId?: string | null;
  defaultRole?: 'INVENTORY_STAFF';
  close: () => void;
  onCreated: () => void;
}) {
  const [branch, selectBranch] = useState<Branch | null>(null);
  const [invitation, setInvitation] = useState<AccountInvitation | null>(null);
  const [assigned, setAssigned] = useState(false);
  const [role, setRole] = useState<string>(defaultRole ?? '');
  const [loadingBranch, setLoadingBranch] = useState(Boolean(defaultBranchId));
  useEffect(() => {
    if (!defaultBranchId) return;
    let active = true;
    const generation = getSessionGeneration();
    void api
      .organization<Branch>(`/branches/${encodeURIComponent(defaultBranchId)}`)
      .then(
        (row) => {
          if (
            active &&
            generation === getSessionGeneration() &&
            row.id === defaultBranchId &&
            row.status === 'ACTIVE'
          )
            selectBranch(row);
        },
        () => {
          /* The branch picker remains available for manual selection. */
        },
      )
      .finally(() => {
        if (active) setLoadingBranch(false);
      });
    return () => {
      active = false;
    };
  }, [defaultBranchId]);
  const usage = useDirectory<{
    usage: {
      users?: { total: number } | null;
      current?: { userLimit: number | null } | null;
    };
  }>('organization', '/subscription').value?.usage;
  const roles = useDirectory<{
    items: { code: string; permissions?: { permission: { name: string } }[] }[];
  }>('identity', '/roles');
  const permissions = roles.value?.items.find(
    (item) => item.code === role,
  )?.permissions;
  const [linked, link] = useState(false);
  const action = useMutation();
  const branchId = branch?.id;
  const branchName = branch?.name;

  async function provision(input: Record<string, string>, branchId: string) {
    const generation = getSessionGeneration();
    const current = await api.organization<Branch>('/branches/' + branchId);
    if (generation !== getSessionGeneration()) return;
    if (current.status !== 'ACTIVE')
      throw new Error('Chi nhánh đã ngừng hoạt động. Vui lòng chọn lại.');
    const account =
      invitation ??
      (await api.identity<AccountInvitation>('/users', {
        method: 'POST',
        body: {
          deferActivation: true,
          email: input.email,
          fullName: input.fullName,
          userType: 'TENANT_STAFF',
          roles: [input.role],
        },
      }));
    if (generation !== getSessionGeneration()) return;
    if (!invitation) {
      setInvitation(account);
      onCreated();
    }
    if (!linked)
      await api.organization(`/branches/${branchId}/users`, {
        method: 'POST',
        body: { userId: account.user.id, isPrimary: true },
      });
    if (generation === getSessionGeneration()) {
      link(true);
      const sent = await api.identity<AccountInvitation>(
        '/users/staff-invitations/' + account.user.id + '/complete',
        { method: 'POST' },
      );
      if (generation !== getSessionGeneration()) return;
      setInvitation(sent);
      setAssigned(true);
      onCreated();
    }
  }

  return (
    <AdminDialog
      title={assigned ? 'Đã thêm nhân viên' : 'Thêm nhân viên'}
      close={close}
      busy={action.busy}
    >
      {assigned && invitation ? (
        <div className="admin-stack">
          <p className="admin-dialog-context" role="status">
            <strong>{invitation.user.email}</strong> đang chờ kích hoạt. Cơ sở{' '}
            <strong>{branchName}</strong>.
          </p>
          <ActivationLink token={invitation.activationToken} />
          {role === 'INVENTORY_STAFF' && (
            <p className="admin-dialog-context">
              Sau khi nhân viên kích hoạt tài khoản, vào danh sách kho và chọn
              “Phân công thủ kho” hoặc “Thay đổi thủ kho” tại kho của cơ sở này.
            </p>
          )}
          <div className="ws-form-actions admin-form-actions">
            <button
              type="button"
              className="ws-button"
              disabled={action.busy}
              onClick={close}
            >
              Xong
            </button>
          </div>
        </div>
      ) : (
        <form
          className="live-form admin-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!branchId) return;
            const input = values(event);
            if (
              !invitation &&
              (!input.fullName ||
                !staffCreationRoles.some((role) => role === input.role))
            )
              return;
            void action.run(() => provision(input, branchId));
          }}
        >
          <Feedback action={action} />
          {!invitation && (
            <div className="id-note">
              Tài khoản nội bộ ·{' '}
              <strong>
                {usage?.users?.total ?? '—'} /{' '}
                {usage?.current?.userLimit ?? '—'}
              </strong>
            </div>
          )}
          {invitation && (
            <p className="admin-dialog-context" role="status">
              Đã tạo tài khoản <strong>{invitation.user.email}</strong>.{' '}
              {linked
                ? 'Đã gán chi nhánh. Kiểm tra danh sách lời mời trước khi thử gửi lại.'
                : 'Hãy hoàn tất gán chi nhánh trước khi gửi lời mời.'}
            </p>
          )}
          <fieldset
            disabled={action.busy || Boolean(invitation)}
            className="ws-form-grid"
          >
            <Field name="fullName" label="Họ tên" required max={150} />
            <Field
              name="email"
              label="Email nhận lời mời"
              type="email"
              required
              max={255}
            />
            <label className="ws-full">
              <span>
                Vai trò{' '}
                <span className="admin-required" aria-hidden="true">
                  *
                </span>
              </span>
              <select
                name="role"
                value={role}
                onChange={(event) => setRole(event.target.value)}
                required
              >
                <option value="" disabled>
                  Chọn vai trò
                </option>
                {staffCreationRoles.map((role) => (
                  <option value={role} key={role}>
                    {roleNames[role]}
                  </option>
                ))}
              </select>
            </label>
          </fieldset>
          {role && (
            <details className="id-note" key={role}>
              <summary>
                Quyền của vai trò đã chọn ({permissions?.length ?? '—'})
              </summary>
              {permissions?.map(({ permission }, i) => (
                <div key={i}>{permission.name}</div>
              )) ?? 'Chưa tải được danh sách quyền.'}
            </details>
          )}
          <fieldset disabled={action.busy || linked}>
            {loadingBranch ? (
              <p role="status">Đang tải cơ sở…</p>
            ) : (
              <StaffBranchPicker
                selected={branch}
                onSelect={selectBranch}
                disabled={action.busy}
              />
            )}
          </fieldset>
          <div className="ws-form-actions admin-form-actions">
            <button
              type="button"
              className="ws-button ws-button--secondary"
              disabled={action.busy}
              onClick={close}
            >
              {invitation ? 'Về danh sách' : 'Hủy'}
            </button>
            <button
              type="submit"
              className="ws-button"
              disabled={!branchId || action.busy}
            >
              {action.busy
                ? 'Đang lưu…'
                : linked
                  ? 'Gửi lời mời'
                  : invitation
                    ? 'Gán cơ sở'
                    : 'Thêm nhân viên'}
            </button>
          </div>
        </form>
      )}
    </AdminDialog>
  );
}
