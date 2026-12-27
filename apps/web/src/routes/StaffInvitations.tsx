import { api } from "../api/client";
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { StatusBadge } from "../components/Badges";
import type { Page } from "../types/domain";
import { AccountIdentity, AdminDialog, Feedback, State } from "./administration-ui";
import { useMutation } from "./administration-form";
import { useDirectory } from "./registration-data";
import { DirectoryPagination } from "./registration-shared";
import {
  CancelInvitationDialog,
  InvitationDelivery,
  InvitationExpiry,
  InvitationState,
  type TenantAdmin,
} from "./TenantProvisioning";

function resendInvitation(id: string) {
  return api.identity("/users/staff-invitations/" + id + "/resend", { method: "POST" });
}

export function StaffInvitationDialog({ account, close, done }: {
  account: TenantAdmin;
  close: () => void;
  done: (action: "resent" | "revoked") => void;
}) {
  const [confirmCancel, setConfirmCancel] = useState(false);
  const action = useMutation();
  if (confirmCancel) return (
    <CancelInvitationDialog
      admin={account}
      area="organization"
      path={`/staff-invitations/${account.id}`}
      close={() => setConfirmCancel(false)}
      onRemoved={() => done("revoked")}
    />
  );
  return (
    <AdminDialog title="Chi tiết lời mời" busy={action.busy} close={close}>
      <div className="admin-stack">
        <AccountIdentity name={account.fullName} email={account.email} />
        <div className="admin-account-status">
          <InvitationState account={account} />
          <InvitationDelivery account={account} />
        </div>
        <p className="admin-dialog-context">Mời lại sẽ gửi liên kết mới đến {account.email} và vô hiệu hóa liên kết cũ.</p>
        <Feedback action={action} />
        <div className="ws-form-actions admin-form-actions">
          <button type="button" className="ws-button ws-button--secondary admin-invitation-cancel"
            disabled={action.busy} onClick={() => setConfirmCancel(true)}>Thu hồi</button>
          <button type="button" className="ws-button ws-button--primary" disabled={action.busy}
            onClick={() => void action.run(async () => {
              await resendInvitation(account.id);
              done("resent");
            })}>{action.busy ? "Đang mời lại…" : "Mời lại"}</button>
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
  const [message, setMessage] = useState("");
  const accounts = useDirectory<Page<TenantAdmin>>(
    "identity",
    `/users/staff-invitations?page=${page}&pageSize=20`,
    revision,
  );
  const reload = () => refresh((value) => value + 1);

  if (cancelTarget)
    return (
      <CancelInvitationDialog
        admin={cancelTarget}
        area="organization"
        path={`/staff-invitations/${cancelTarget.id}`}
        close={() => setCancelTarget(null)}
        onRemoved={() => {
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
            `${accounts.value.total.toLocaleString("vi-VN")} lời mời`}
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
      <div className="staff-invitations__body" aria-busy={accounts.loading}>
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
                    <AccountIdentity
                      name={account.fullName}
                      email={account.email}
                    />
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
                            account.status === "ACTIVE"
                              ? "Đã kích hoạt"
                              : undefined
                          }
                        />
                        <InvitationExpiry account={account} />
                        {account.activatedAt && (
                          <small>
                            {new Date(account.activatedAt).toLocaleDateString(
                              "vi-VN",
                            )}
                          </small>
                        )}
                      </div>
                    </div>
                    <div className="ws-actions admin-account-actions">
                      {account.status === "INVITED" && (
                        <button
                          className="ws-button"
                          disabled={sending}
                          type="button"
                          onClick={async () => {
                            if (
                              !window.confirm(
                                "Gửi lại lời mời cho " +
                                  account.email +
                                  "? Liên kết cũ sẽ hết hiệu lực.",
                              )
                            )
                              return;
                            send(true);
                            try {
                              await resendInvitation(account.id);
                              setMessage("Đã xếp hàng gửi lời mời mới.");
                              refresh((x) => x + 1);
                            } catch (e) {
                              setMessage(
                                e instanceof Error
                                  ? e.message
                                  : "Chưa gửi được lời mời.",
                              );
                            } finally {
                              send(false);
                            }
                          }}
                        >
                          Gửi lại
                        </button>
                      )}
                      {account.status === "INVITED" && (
                        <button
                          type="button"
                          className="ws-button ws-button--secondary admin-invitation-cancel"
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
            <p>Chưa có lời mời nhân viên.</p>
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
