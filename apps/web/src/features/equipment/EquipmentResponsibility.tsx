import { useState, type FormEvent } from "react";
import { useDirectory, errorText } from "../../routes/registration-data";
import { api } from "../../api/client";
import { getSessionGeneration } from "../../auth/session";
import { ServiceCard } from "../workspace/ServiceDetailUI";
import { AdminDialog } from "../../routes/administration-ui";
import type { Page } from "../../types/domain";
import "../workspace/service-quality.css";
type Branch = { id: string; name: string; status: string };
type Responsibility = {
  soldBranchId: string | null;
  serviceBranchId: string | null;
  effectiveBranchId: string | null;
  source: string;
  branches: Record<string, Branch | null>;
  updatedAt: string;
  canEdit: boolean;
  retired: boolean;
};
export default function EquipmentResponsibility({ id }: { id: string }) {
  const [revision, reload] = useState(0),
    [open, setOpen] = useState(false),
    [sold, setSold] = useState(""),
    [service, setService] = useState(""),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const path = "/equipment/" + id + "/responsibility";
  const state = useDirectory<Responsibility>("assetM2", path, revision);
  const branches = useDirectory<Page<Branch>>(
    "organization",
    open ? "/branches?status=ACTIVE&pageSize=100" : null,
  );
  const value = state.value;
  const label = (key: string | null | undefined) =>
    key
      ? (value?.branches[key]?.name ?? "Chi nhánh không còn khả dụng")
      : "Chưa ghi nhận";
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy || !value) return;
    setBusy(true);
    setError("");
    const generation = getSessionGeneration();
    try {
      await api.assetM2(path, {
        method: "PUT",
        body: {
          soldBranchId: sold || null,
          serviceBranchId: service || null,
          updatedAt: value.updatedAt,
          reason,
        },
      });
      if (generation === getSessionGeneration()) {
        setOpen(false);
        reload((v) => v + 1);
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <ServiceCard
      title="Trách nhiệm chi nhánh"
      actions={
        value?.canEdit && !value.retired ? (
          <button
            className="ws-button ws-button--secondary"
            onClick={() => {
              setSold(value.soldBranchId ?? "");
              setService(value.serviceBranchId ?? "");
              setReason("");
              setError("");
              setOpen(true);
            }}
          >
            Cấu hình yêu cầu mới
          </button>
        ) : undefined
      }
    >
      {state.loading ? (
        <p role="status">Đang xác định chi nhánh…</p>
      ) : state.error ? (
        <p role="alert">{state.error}</p>
      ) : (
        <dl className="responsibility-facts">
          <dt>Chi nhánh bán / bàn giao</dt>
          <dd>{label(value?.soldBranchId)}</dd>
          <dt>Chi nhánh tiếp nhận yêu cầu mới</dt>
          <dd>{label(value?.effectiveBranchId)}</dd>
          <dt>Căn cứ phân bổ</dt>
          <dd>
            {
              {
                EQUIPMENT: "Chỉ định riêng cho thiết bị",
                SITE: "Theo địa điểm khách hàng",
                SALE: "Theo chi nhánh bán",
                NONE: "Chưa có đơn vị phụ trách",
              }[value?.source ?? "NONE"]
            }
          </dd>
        </dl>
      )}
      <p>
        Chi nhánh thực hiện từng lần sửa chữa được lưu trên lệnh công việc. Cấu
        hình này áp dụng cho yêu cầu tạo sau khi lưu.
      </p>
      {open && (
        <AdminDialog
          title="Chi nhánh phụ trách thiết bị"
          busy={busy}
          close={() => setOpen(false)}
        >
          <form className="service-quality-form" onSubmit={save}>
            <label>
              Chi nhánh bán / bàn giao
              <select
                disabled={
                  !!value?.soldBranchId || branches.loading || !!branches.error
                }
                value={sold}
                onChange={(e) => setSold(e.target.value)}
              >
                <option value="">Chưa xác định</option>
                {branches.value?.items.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            {value?.soldBranchId && (
              <p>Chi nhánh đã ghi nhận được giữ làm lịch sử gốc.</p>
            )}
            <label>
              Chi nhánh tiếp nhận riêng
              <select
                disabled={branches.loading || !!branches.error}
                value={service}
                onChange={(e) => setService(e.target.value)}
              >
                <option value="">Kế thừa mặc định</option>
                {branches.value?.items.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Lý do
              <textarea
                required
                maxLength={1000}
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            {(error || branches.error) && (
              <p role="alert">{error || branches.error}</p>
            )}
            <div className="service-quality-actions">
              <button
                className="ws-button ws-button--secondary"
                type="button"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                Hủy
              </button>
              <button
                className="ws-button"
                disabled={busy || branches.loading || !!branches.error}
              >
                {busy ? "Đang lưu…" : "Lưu cấu hình"}
              </button>
            </div>
          </form>
        </AdminDialog>
      )}
    </ServiceCard>
  );
}
