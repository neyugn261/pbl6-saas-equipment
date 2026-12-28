import { StaffDuties } from "../features/workspace/TenantGovernance";
import { Link } from "react-router-dom";
import { useId, useState } from "react";
import { Building2, KeyRound, LockKeyhole, ShieldCheck } from "lucide-react";
import { api } from "../api/client";
import { StatusBadge } from "../components/Badges";
import { StaffBranchAssignment } from "../features/workspace/BranchManagement";
import {
  roleNames,
  type WorkspaceRole,
} from "../features/workspace/role-workspace";
import {
  AccountIdentity,
  AdminDialog,
  Feedback,
  State,
} from "./administration-ui";
import { useMutation } from "./administration-form";
import { useDirectory } from "./registration-data";

export type ManagedUser = {
  id: string;
  fullName: string;
  email: string;
  userType: string;
  roles: string[];
  status: string;
};

type Role = {
  permissions?: { permission: { code: string; name: string } }[];
  code: string;
  name: string;
  userType: string;
};

export default function UserManagement({
  user,
  canAssignBranch,
  canAssignRoles,
  canReissuePassword,
  close,
  onUpdated,
  membership,
  siteOnly = false,
}: {
  membership?: { name: string; remove: () => void };
  siteOnly?: boolean;
  user: ManagedUser;
  canAssignBranch: boolean;
  canAssignRoles: boolean;
  canReissuePassword: boolean;
  close: () => void;
  onUpdated: () => void;
}) {
  const [reason,setReason]=useState("");
  const [confirming, confirmLock] = useState(false);
  const panelId = useId();
  const [tab, setTab] = useState(
    canAssignBranch ? "branch" : canAssignRoles ? "roles" : "status",
  );
  const [status, setStatus] = useState(user.status);
  const [assignedRoles, setAssignedRoles] = useState(user.roles);
  const [draftRoles, setDraftRoles] = useState(user.roles);
  const roles = useDirectory<{ items: Role[] }>(
    "identity",
    canAssignRoles ? "/roles" : null,
  );
  const action = useMutation();
  const tabs = [
    ...(canAssignBranch
      ? [{ id: "branch", label: "Cơ sở chính", Icon: Building2 }]
      : []),
    ...(canAssignRoles
      ? [{ id: "roles", label: "Vai trò", Icon: ShieldCheck }]
      : []),
    { id: "status", label: "Trạng thái", Icon: LockKeyhole },
    ...(canReissuePassword
      ? [{ id: "password", label: "Mật khẩu", Icon: KeyRound }]
      : []),
  ];
  const canChangeStatus = status === "ACTIVE" || status === "SUSPENDED";
  const nextStatus = status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";

  return (
    <AdminDialog
      title="Quản lý người dùng"
      className={
        membership ? "admin-user-dialog personnel-dialog" : "admin-user-dialog"
      }
      close={close}
      busy={action.busy}
    >
      <div className="admin-user-summary">
        <AccountIdentity name={user.fullName} email={user.email} />
        <StatusBadge status={status} />
      </div>
      <div className="admin-user-layout">
        {tabs.length > 1 && (
          <nav className="admin-user-nav" aria-label="Mục quản lý người dùng">
            {tabs.map(({ id, label, Icon }) => (
              <button
                type="button"
                key={id}
                aria-pressed={id === tab}
                aria-controls={`${panelId}-${id}`}
                disabled={action.busy}
                onClick={() => setTab(id)}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        )}
        <div className="admin-user-content">
          <Feedback action={action} />
          {canAssignBranch && (
            <section id={`${panelId}-branch`} hidden={tab !== "branch"}>
              <StaffBranchAssignment
                userId={user.id}
                onSaved={onUpdated}
                technician={assignedRoles.includes("TECHNICIAN")}
              />
            </section>
          )}
          {canAssignRoles && (
            <section id={`${panelId}-roles`} hidden={tab !== "roles"}>
              <h3>Vai trò được cấp</h3>
              {canAssignBranch && tab==="roles" && (assignedRoles.some(r=>!draftRoles.includes(r))||draftRoles.some(r=>!assignedRoles.includes(r)))&&<div className="id-note">
                <strong>Kiểm tra trước khi đổi quyền</strong>
                <p>Nhân viên sẽ phải đăng nhập lại. Hãy bàn giao việc đang làm và đối soát phụ tùng trước khi đổi vai trò.</p>
                <StaffDuties id={user.id}/>
              </div>}
              <details className="ta-fold">
                <summary>Quyền theo vai trò đang chọn</summary>
                {roles.value?.items
                  .filter((r) => draftRoles.includes(r.code))
                  .map((r) => (
                    <div key={r.code}>
                      <strong>
                        {roleNames[r.code as WorkspaceRole] ?? r.name}
                      </strong>
                      <ul>
                        {r.permissions?.map(({ permission: p }) => (
                          <li key={p.code} title={p.code}>
                            {p.name}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
              </details>
              <form
                className="live-form admin-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!roles.value) return;
                  void action.run(async () => {
                    await api.identity(`/users/${user.id}/roles`, {
                      method: "PATCH",
                      body: { roles: draftRoles },
                    });
                    setAssignedRoles(draftRoles);
                    action.setMessage("Đã lưu vai trò.");
                    onUpdated();
                  });
                }}
              >
                <State {...roles} />
                <fieldset
                  className="admin-role-options"
                  disabled={action.busy || !roles.value}
                >
                  {roles.value?.items
                    .filter(
                      (role) =>
                        role.userType === user.userType &&
                        !["TENANT_ADMIN", "PLATFORM_ADMIN"].includes(
                          role.code,
                        ) &&
                        (role.code !== "DISPATCHER" ||
                          assignedRoles.includes("DISPATCHER")),
                    )
                    .map((role) => (
                      <label className="live-check" key={role.code}>
                        <input
                          type="checkbox"
                          checked={draftRoles.includes(role.code)}
                          onChange={(event) => {
                            const checked = event.target.checked;
                            setDraftRoles((current) =>
                              checked
                                ? [...current, role.code]
                                : current.filter((code) => code !== role.code),
                            );
                          }}
                        />
                        <span>
                          {roleNames[role.code as WorkspaceRole] ?? role.name}
                        </span>
                      </label>
                    ))}
                </fieldset>
                <div className="ws-form-actions admin-form-actions">
                  <button
                    type="submit"
                    className="ws-button"
                    disabled={action.busy || !roles.value}
                  >
                    {action.busy ? "Đang lưu…" : "Lưu vai trò"}
                  </button>
                </div>
              </form>
            </section>
          )}
          <section id={`${panelId}-status`} hidden={tab !== "status"}>
            <h3>Trạng thái tài khoản</h3>
            {canAssignBranch && (
              <Link to={"/app/organization/activity?userId=" + user.id}>
                Lịch sử vai trò và cơ sở
              </Link>
            )}
            {confirming && status === "ACTIVE" && tab === "status" && (
              <>
                <h4>Vô hiệu hóa tài khoản {user.fullName}?</h4>
                <StaffDuties id={user.id} />
                <button
                  type="button"
                  className="ws-button ws-button--secondary"
                  onClick={() => confirmLock(false)}
                >
                  Hủy
                </button>
              </>
            )}
            {membership && (
              <div className="personnel-action">
                <div>
                  <h3>{membership.name}</h3>
                  <p>Chỉ thu hồi quyền của nhân viên tại cơ sở này.</p>
                </div>
                <button
                  className="ws-button ws-button--secondary personnel-danger"
                  type="button"
                  disabled={action.busy}
                  onClick={membership.remove}
                >
                  Gỡ khỏi cơ sở
                </button>
              </div>
            )}
            {!siteOnly && (
              <div className={membership ? "personnel-action" : undefined}>
                <div>
                  <h3>Trạng thái tài khoản</h3>
                  {canChangeStatus && (
                    <p>
                      {status === "ACTIVE"
                        ? "Tạm khóa sẽ chặn đăng nhập và kết thúc các phiên hiện có."
                        : "Mở khóa cho phép người dùng đăng nhập lại."}
                    </p>
                  )}
                  {status === "INVITED" && (
                    <p>
                      Người dùng cần mở lời mời và đặt mật khẩu để kích hoạt tài
                      khoản.
                    </p>
                  )}
                  {status === "DISABLED" && (
                    <p>Tài khoản đang bị chặn đăng nhập.</p>
                  )}
                </div>
                {canChangeStatus && canAssignBranch && <label className="id-field">Lý do {status==="ACTIVE"?"tạm khóa":"mở khóa"}
                  <textarea rows={2} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Ghi lý do để lưu vào nhật ký quản trị" />
                </label>}
                {canChangeStatus && (
                  <div
                    className={
                      membership
                        ? "personnel-buttons"
                        : "ws-form-actions admin-form-actions"
                    }
                  >
                    <button
                      type="button"
                      className="ws-button ws-button--secondary"
                      disabled={action.busy}
                      onClick={() => {
                        if (
                          canAssignBranch &&
                          status === "ACTIVE" &&
                          !confirming
                        ) {
                          confirmLock(true);
                          return;
                        }
                        void action.run(async () => {
                          if(canAssignBranch&&!reason.trim())throw new Error("Vui lòng ghi lý do thay đổi trạng thái.");
                          await api.identity(`/users/${user.id}/status`, {
                            method: "POST",
                            body: { status: nextStatus, ...(canAssignBranch?{reason:reason.trim()}:{}) },
                          });
                          setReason("");setStatus(nextStatus);
                          confirmLock(false);
                          action.setMessage(
                            nextStatus === "SUSPENDED"
                              ? "Đã tạm khóa tài khoản."
                              : "Đã mở khóa tài khoản.",
                          );
                          onUpdated();
                        });
                      }}
                    >
                      {nextStatus === "SUSPENDED"
                        ? confirming
                          ? "Tiếp tục khóa"
                          : "Tạm khóa"
                        : "Mở khóa"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
          {canReissuePassword && (
            <section id={`${panelId}-password`} hidden={tab !== "password"}>
              <h3>Cấp lại mật khẩu</h3>
              {status === "ACTIVE" ? (
                <>
                  <p>
                    Servio gửi mật khẩu tạm đến email của nhân viên. Nhân viên
                    dùng mật khẩu tạm để xác nhận và tự đặt mật khẩu mới.
                  </p>
                  <div className="ws-form-actions admin-form-actions">
                    <button
                      type="button"
                      className="ws-button"
                      disabled={action.busy}
                      onClick={() =>
                        void action.run(async () => {
                          await api.identity(
                            `/users/${user.id}/password-reissue`,
                            { method: "POST" },
                          );
                          action.setMessage(
                            `Đã xếp hàng gửi mật khẩu tạm đến ${user.email}.`,
                          );
                        })
                      }
                    >
                      <KeyRound size={16} aria-hidden="true" /> Cấp lại mật khẩu
                    </button>
                  </div>
                </>
              ) : (
                <p>Chức năng này dành cho tài khoản đang hoạt động.</p>
              )}
            </section>
          )}
        </div>
      </div>
    </AdminDialog>
  );
}
