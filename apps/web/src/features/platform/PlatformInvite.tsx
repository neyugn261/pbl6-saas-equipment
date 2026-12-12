import { useState } from "react";
import { api } from "../../api/client";
import { AdminDialog, Feedback, Field } from "../../routes/administration-ui";
import { useMutation, values } from "../../routes/administration-form";
import PlatformPicker from "./PlatformPicker";
export default function PlatformInvite({
  close,
  saved,
}: {
  close: () => void;
  saved: () => void;
}) {
  const [tenantId, select] = useState(""),
    action = useMutation();
  return (
    <AdminDialog
      title="Mời quản trị viên doanh nghiệp"
      close={close}
      busy={action.busy}
    >
      <form
        className="live-form admin-form"
        onSubmit={(e) => {
          e.preventDefault();
          const input = values(e);
          void action.run(async () => {
            if (!tenantId)
              throw new Error("Chọn doanh nghiệp trước khi gửi lời mời.");
            await api.identity(`/platform/tenants/${tenantId}/admins`, {
              method: "POST",
              body: {
                fullName: input.fullName,
                email: input.email,
                ...(input.phone ? { phone: input.phone } : {}),
              },
            });
            saved();
          });
        }}
      >
        <p>
          Chọn doanh nghiệp hiện có. Hệ thống tạo lời mời qua Identity; việc gửi
          thư và kích hoạt được theo dõi riêng.
        </p>
        <Feedback action={action} />
        <fieldset disabled={action.busy}>
          <PlatformPicker
            activeOnly
            label="Doanh nghiệp nhận quản trị viên"
            path="/tenants"
            selected={tenantId}
            onChange={select}
          />
          <div className="ws-form-grid">
            <Field name="fullName" label="Họ tên" required max={150} />
            <Field
              name="email"
              label="Email đăng nhập"
              type="email"
              required
              max={254}
            />
            <Field name="phone" label="Điện thoại" max={30} />
          </div>
          <div className="ws-actions">
            <button
              type="button"
              className="ws-button ws-button--secondary"
              onClick={close}
            >
              Hủy
            </button>
            <button type="submit" className="ws-button" disabled={!tenantId}>
              Gửi lời mời
            </button>
          </div>
        </fieldset>
      </form>
    </AdminDialog>
  );
}
