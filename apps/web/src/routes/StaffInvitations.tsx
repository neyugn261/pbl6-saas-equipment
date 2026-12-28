import './identity.css';
import { ActivationLink } from './TenantProvisioning';
import { api } from '../api/client';
import { useState, useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import { StatusBadge } from '../components/Badges';
import {
  roleNames,
  staffCreationRoles,
  type WorkspaceRole,
} from '../features/workspace/role-workspace';
import {
  AccountIdentity,
  AdminDialog,
  Feedback,
  State,
} from './administration-ui';
import { useMutation } from './administration-form';
import { useDirectory } from './registration-data';
import { DirectoryPagination } from './registration-shared';
import {
  CancelInvitationDialog,
  InvitationDelivery,
  InvitationExpiry,
  InvitationState,
  type TenantAdmin,
} from './TenantProvisioning';

function useClock() {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
function delay(account: TenantAdmin, now: number) {
  const created = account.invitation?.createdAt;
  return created
    ? Math.max(0, Math.ceil((Date.parse(created) + 60000 - now) / 1000))
    : 0;
}
function remaining(account: TenantAdmin, now: number) {
  if (account.status !== 'INVITED' || !account.invitation) return null;
  const minutes = Math.ceil(
    (Date.parse(account.invitation.expiresAt) - now) / 60000,
  );
  return minutes > 0 && !account.invitation.usedAt ? (
    <small>
      Còn {Math.floor(minutes / 60)} giờ {minutes % 60} phút
    </small>
  ) : null;
}
function resendInvitation(id: string) {
  return api.identity('/users/staff-invitations/' + id + '/resend', {
    method: 'POST',
  });
}

export function StaffInvitationDialog({
  account,
  close,
  done,
}: {
  account: TenantAdmin;
  close: () => void;
  done: (action: 'resent' | 'revoked') => void;
}) {
  const now = useClock();
  const wait = delay(account, now);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const action = useMutation();
  if (confirmCancel)
    return (
      <CancelInvitationDialog
        admin={account}
        area="organization"
        path={`/staff-invitations/${account.id}`}
        close={() => setConfirmCancel(false)}
        onRemoved={() => done('revoked')}
      />
    );
  return (
    <AdminDialog title="Chi tiết lời mời" busy={action.busy} close={close}>
      <div className="admin-stack">
        <AccountIdentity name={account.fullName} email={account.email} />
        <div className="admin-account-status">
          <InvitationState account={account} />
          <InvitationDelivery account={account} />
          {remaining(account, now)}
        </div>
        {!account.invitation ? (
          <a href={'/app/organization/users?staffId=' + account.id}>
            Kiểm tra chi nhánh và hoàn tất lời mời trong mục Người dùng
          </a>
        ) : (
          <p className="admin-dialog-context">
            Mời lại sẽ gửi liên kết mới đến {account.email} và vô hiệu hóa liên
            kết cũ.
          </p>
        )}
        <Feedback action={action} />
        <div className="ws-form-actions admin-form-actions">
          <button
            type="button"
            className="ws-button ws-button--secondary admin-invitation-cancel"
            disabled={action.busy}
            onClick={() => setConfirmCancel(true)}
          >
            Thu hồi
          </button>
          <button
            type="button"
            className="ws-button ws-button--primary"
            disabled={!account.invitation || action.busy || wait > 0}
            onClick={() =>
              void action.run(async () => {
                await resendInvitation(account.id);
                done('resent');
              })
            }
          >
            {action.busy
              ? 'Đang mời lại…'
              : wait
                ? 'Mời lại sau ' + wait + 's'
                : 'Mời lại'}
          </button>
        </div>
      </div>
    </AdminDialog>
  );
}

export default function StaffInvitations({
  close,
  onRemoved,
}: {
  close: () => void;
  onRemoved: () => void;
}) {
  const [sending, send] = useState(false);
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const [cancelTarget, setCancelTarget] = useState<TenantAdmin | null>(null);
  const [token, setToken] = useState<string>();
  const [message, setMessage] = useState('');
  const now = useClock();
  const [q, search] = useState(''),
    [role, setRole] = useState(''),
    [branch, setBranch] = useState(''),
    [state, setState] = useState(''),
    [mail, setMail] = useState('');
  const data = useDirectory<{
    branches: { id: string; name: string }[];
    items: (TenantAdmin & { branchId: string | null })[];
  }>('organization', '/branches/review/invitations', revision);
  const filtered = data.value?.items.filter((a) => {
    const delivery = a.invitation?.activationDelivery;
    const activation =
      a.status !== 'INVITED'
        ? a.status
        : !a.invitation
          ? 'DRAFT'
          : a.invitation.usedAt || Date.parse(a.invitation.expiresAt) <= now
            ? 'EXPIRED'
            : 'VALID';
    const sent = delivery?.lastError ? 'FAILED' : (delivery?.status ?? 'NONE');
    return (
      (!role || a.roles?.includes(role)) &&
      (!branch || (a.branchId ?? 'none') === branch) &&
      (!state || activation === state) &&
      (!mail || sent === mail) &&
      (a.email + ' ' + a.fullName)
        .toLowerCase()
        .includes(q.trim().toLowerCase())
    );
  });
  const accounts = {
    ...data,
    value: filtered
      ? {
          total: filtered.length,
          items: filtered.slice((page - 1) * 20, page * 20),
        }
      : undefined,
  };
  const change =
    (fn: (s: string) => void) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      fn(e.target.value);
      setPage(1);
    };
  const reload = () => refresh((value) => value + 1);

  if (cancelTarget)
    return (
      <CancelInvitationDialog
        admin={cancelTarget}
        area="organization"
        path={`/staff-invitations/${cancelTarget.id}`}
        close={() => setCancelTarget(null)}
        onRemoved={() => {
          setToken(undefined);
          setMessage(`Đã thu hồi lời mời của ${cancelTarget.fullName}.`);
          setCancelTarget(null);
          if (page > 1 && accounts.value?.items.length === 1) setPage(page - 1);
          reload();
          onRemoved();
        }}
      />
    );

  return (
    <AdminDialog
      title="Lời mời nhân viên"
      className="staff-invitations-dialog"
      close={close}
    >
      <div className="staff-invitations__toolbar">
        <span>
          {accounts.value &&
            `${accounts.value.total.toLocaleString('vi-VN')} lời mời`}
        </span>
        <button
          type="button"
          className="ws-button ws-button--secondary"
          disabled={accounts.loading}
          onClick={reload}
        >
          <RefreshCw size={15} aria-hidden="true" /> Cập nhật trạng thái
        </button>
      </div>
      <div className="id-filters">
        <label>
          Tìm nhân viên
          <input
            type="search"
            placeholder="Tên hoặc email"
            value={q}
            onChange={change(search)}
          />
        </label>
        <label>
          Vai trò
          <select value={role} onChange={change(setRole)}>
            <option value="">Tất cả</option>
            {staffCreationRoles.map((r) => (
              <option key={r} value={r}>
                {roleNames[r]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Chi nhánh
          <select value={branch} onChange={change(setBranch)}>
            <option value="">Tất cả</option>
            <option value="none">Chưa phân công</option>
            {data.value?.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Kích hoạt
          <select value={state} onChange={change(setState)}>
            <option value="">Tất cả</option>
            <option value="DRAFT">Chưa phát hành</option>
            <option value="VALID">Còn hạn</option>
            <option value="EXPIRED">Hết hạn</option>
            <option value="ACTIVE">Đã kích hoạt</option>
            <option value="SUSPENDED">Tạm khóa</option>
          </select>
        </label>
        <label>
          Email
          <select value={mail} onChange={change(setMail)}>
            <option value="">Tất cả</option>
            <option value="SENT">Đã gửi</option>
            <option value="PENDING">Chờ gửi</option>
            <option value="FAILED">Gửi lỗi</option>
            <option value="NONE">Chưa gửi</option>
            <option value="EXPIRED">Đã dừng</option>
          </select>
        </label>
      </div>
      <div className="staff-invitations__body" aria-busy={accounts.loading}>
        {token && <ActivationLink token={token} />}
        {message && (
          <p className="live-success" role="status">
            {message}
          </p>
        )}
        <State {...accounts} retry={reload} />
        {accounts.value &&
          (accounts.value.items.length ? (
            <>
              <div
                className="staff-invitations__row staff-invitations__head"
                aria-hidden="true"
              >
                <span>Nhân viên</span>
                <div className="staff-invitations__states">
                  <span>Gửi email</span>
                  <span>Kích hoạt</span>
                </div>
                <span>Thao tác</span>
              </div>
              <ul
                className="admin-work-list staff-invitations__list"
                aria-label="Danh sách lời mời"
              >
                {accounts.value.items.map((account) => (
                  <li className="staff-invitations__row" key={account.id}>
                    <div className="id-person">
                      <AccountIdentity
                        name={account.fullName}
                        email={account.email}
                      />
                      <small>
                        {account.roles
                          ?.map((r) => roleNames[r as WorkspaceRole] ?? r)
                          .join(', ')}{' '}
                        ·{' '}
                        {data.value?.branches.find(
                          (b) => b.id === account.branchId,
                        )?.name ?? 'Chưa phân công'}
                      </small>
                    </div>
                    <div className="staff-invitations__states">
                      <div
                        className="admin-account-status"
                        role="group"
                        aria-label="Trạng thái gửi email"
                      >
                        <span
                          className="staff-invitations__label"
                          aria-hidden="true"
                        >
                          Gửi email
                        </span>
                        <InvitationDelivery account={account} />
                        {remaining(account, now)}
                      </div>
                      <div
                        className="admin-account-status"
                        role="group"
                        aria-label="Trạng thái kích hoạt"
                      >
                        <span
                          className="staff-invitations__label"
                          aria-hidden="true"
                        >
                          Kích hoạt
                        </span>
                        <StatusBadge
                          status={account.status}
                          label={
                            account.status === 'ACTIVE'
                              ? 'Đã kích hoạt'
                              : undefined
                          }
                        />
                        {account.invitation ? (
                          <InvitationExpiry account={account} />
                        ) : account.status === 'INVITED' ? (
                          <small>Chưa phát hành</small>
                        ) : null}
                        {remaining(account, now)}
                        {account.activatedAt && (
                          <small>
                            {new Date(account.activatedAt).toLocaleDateString(
                              'vi-VN',
                            )}
                          </small>
                        )}
                      </div>
                    </div>
                    <div className="ws-actions admin-account-actions">
                      {account.status === 'INVITED' &&
                      !account.invitation &&
                      !account.branchId ? (
                        <a
                          className="ws-button"
                          href={'/app/organization/users?staffId=' + account.id}
                        >
                          Gán chi nhánh
                        </a>
                      ) : (
                        account.status === 'INVITED' && (
                          <button
                            className="ws-button"
                            disabled={sending || delay(account, now) > 0}
                            type="button"
                            onClick={async () => {
                              if (
                                !window.confirm(
                                  account.invitation
                                    ? 'Gửi lại lời mời cho ' +
                                        account.email +
                                        '? Liên kết cũ sẽ hết hiệu lực.'
                                    : 'Gửi lời mời cho ' + account.email + '?',
                                )
                              )
                                return;
                              send(true);
                              try {
                                setToken(undefined);
                                if (account.invitation)
                                  await resendInvitation(account.id);
                                else {
                                  const result = await api.identity<{
                                    activationToken?: string;
                                  }>(
                                    '/users/staff-invitations/' +
                                      account.id +
                                      '/complete',
                                    { method: 'POST' },
                                  );
                                  setToken(result.activationToken);
                                }
                                setMessage('Đã phát hành lời mời mới.');
                                refresh((x) => x + 1);
                              } catch (e) {
                                setMessage(
                                  e instanceof Error
                                    ? e.message
                                    : 'Chưa gửi được lời mời.',
                                );
                              } finally {
                                send(false);
                              }
                            }}
                          >
                            {!account.invitation
                              ? 'Gửi lời mời'
                              : delay(account, now)
                                ? 'Gửi lại sau ' + delay(account, now) + 's'
                                : 'Gửi lại'}
                          </button>
                        )
                      )}
                      {account.status === 'INVITED' && (
                        <button
                          type="button"
                          className="ws-button ws-button--secondary admin-invitation-cancel"
                          disabled={sending}
                          onClick={() => setCancelTarget(account)}
                        >
                          Thu hồi lời mời
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>Không có lời mời phù hợp.</p>
          ))}
      </div>
      {accounts.value && accounts.value.total > 20 && (
        <DirectoryPagination
          page={page}
          total={accounts.value.total}
          label="lời mời"
          onChange={setPage}
        />
      )}
    </AdminDialog>
  );
}
