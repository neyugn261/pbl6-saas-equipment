import { maintenanceLabel } from "../equipment/maintenance-label";
import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, Plus, Trash2 } from "lucide-react";
import { api } from "../../api/client";
import { getSessionGeneration, useSession } from "../../auth/session";
import { AdminDialog } from "../../routes/administration-ui";
import { useDirectory, errorText } from "../../routes/registration-data";
import type { Page } from "../../types/domain";
import "./maintenance-and-skills.css";

type Item = {
  id: string;
  title: string;
  action: string;
  instructions?: string;
  required: boolean;
  allowNotApplicable: boolean;
};
type Plan = {
  id: string;
  name: string;
  description: string | null;
  status: string;
  frequencyUnit: string;
  frequencyValue: number;
  nextDueDate: string;
  scheduleMode: string;
  fixedDates: string[] | null;
  endDate: string | null;
  commitmentId: string | null;
  policyVersionId: string | null;
  maxOccurrences: number | null;
  checklist: Item[] | null;
  updatedAt: string;
};
const actions: Record<string, string> = {
  SAFETY_CHECK: "Kiểm tra an toàn",
  INSPECT: "Kiểm tra",
  MEASURE: "Đo thông số",
  CLEAN: "Vệ sinh",
  LUBRICATE: "Bôi trơn",
  TIGHTEN: "Siết chặt",
  ADJUST: "Hiệu chỉnh",
  CALIBRATE: "Hiệu chuẩn",
  REPLACE: "Thay thế",
  TEST: "Chạy thử",
};
export default function MaintenanceAdjustmentButton({
  equipmentId,
  planId,
  onSaved,
}: {
  equipmentId?: string;
  planId?: string;
  onSaved?: () => void;
}) {
  const { profile } = useSession();
  const [open, setOpen] = useState(false);
  if (
    !profile?.roles.some((r) => r === "TENANT_ADMIN" || r === "SERVICE_MANAGER")
  )
    return null;
  return (
    <>
      <button
        type="button"
        className="ws-button ws-button--secondary"
        onClick={() => setOpen(true)}
      >
        <CalendarDays size={16} aria-hidden="true" /> Điều chỉnh lịch & nội dung
      </button>
      {open && (
        <AdjustmentDialog
          key={(planId || equipmentId || "plan") + getSessionGeneration()}
          equipmentId={equipmentId}
          planId={planId}
          close={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            onSaved?.();
          }}
        />
      )}
    </>
  );
}
function AdjustmentDialog({
  equipmentId,
  planId,
  close,
  onSaved,
}: {
  equipmentId?: string;
  planId?: string;
  close: () => void;
  onSaved: () => void;
}) {
  const [page, setPage] = useState(1),
    [selected, choose] = useState(""),
    [busy, setBusy] = useState(false);
  const plans = useDirectory<Page<Plan>>(
    "maintenance",
    !planId && equipmentId
      ? "/maintenance-plans?" +
          new URLSearchParams({
            equipmentId,
            page: String(page),
            pageSize: "20",
          })
      : null,
  );
  const id =
    planId ||
    selected ||
    plans.value?.items.find((x) => x.status !== "INACTIVE")?.id ||
    plans.value?.items[0]?.id;
  const context = useDirectory<{ plan: Plan; generatedDates: string[] }>(
    "maintenance",
    id ? "/maintenance-plans/" + id + "/adjustment-context" : null,
  );
  const loading = plans.loading || context.loading;
  return (
    <AdminDialog
      title="Điều chỉnh bảo trì thiết bị"
      close={close}
      busy={busy}
      className="maintenance-adjust-dialog"
    >
      <div className="management-editor-body">
        {!planId && (
          <div className="management-editor-fields">
            <label>
              Kế hoạch của thiết bị
              <select
                disabled={busy || plans.loading || !!plans.error}
                value={id ?? ""}
                onChange={(e) => choose(e.target.value)}
              >
                {!plans.value?.items.length && (
                  <option value="">Chưa có kế hoạch</option>
                )}
                {plans.value?.items.map((p) => (
                  <option key={p.id} value={p.id}>
                    {maintenanceLabel(p.name)}
                    {p.status === "INACTIVE" ? " · Đã ngừng" : ""}
                  </option>
                ))}
              </select>
            </label>
            {(plans.value?.total ?? 0) > 20 && (
              <div className="management-editor-actions">
                <button
                  className="ws-button ws-button--secondary"
                  disabled={busy || page === 1}
                  onClick={() => {
                    setPage((p) => p - 1);
                    choose("");
                  }}
                >
                  Trước
                </button>
                <span>Trang {page}</span>
                <button
                  className="ws-button ws-button--secondary"
                  disabled={busy || page * 20 >= (plans.value?.total ?? 0)}
                  onClick={() => {
                    setPage((p) => p + 1);
                    choose("");
                  }}
                >
                  Sau
                </button>
              </div>
            )}
          </div>
        )}
        {loading ? (
          <p role="status">Đang tải cấu hình bảo trì…</p>
        ) : plans.error || context.error ? (
          <p className="management-editor-error" role="alert">
            {plans.error || context.error}
          </p>
        ) : context.value ? (
          context.value.plan.status === "INACTIVE" ? (
            <p>
              Kế hoạch đã ngừng, chỉ được tra cứu lịch sử.{" "}
              <Link to={"/app/maintenance/" + id + "?kind=plan"}>Mở hồ sơ</Link>
            </p>
          ) : (
            <AdjustmentForm
              key={context.value.plan.id + context.value.plan.updatedAt}
              plan={context.value.plan}
              generatedDates={context.value.generatedDates}
              onBusy={setBusy}
              close={close}
              onSaved={onSaved}
            />
          )
        ) : (
          <p>
            Thiết bị chưa có lịch bảo trì để điều chỉnh. Lập lịch từ cam kết
            hiện có trước khi cập nhật.
          </p>
        )}
      </div>
    </AdminDialog>
  );
}
function AdjustmentForm({
  plan,
  generatedDates,
  onBusy,
  close,
  onSaved,
}: {
  plan: Plan;
  generatedDates: string[];
  onBusy: (busy: boolean) => void;
  close: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(maintenanceLabel(plan.name)),
    [description, setDescription] = useState(plan.description ?? "");
  const [unit, setUnit] = useState(plan.frequencyUnit),
    [frequency, setFrequency] = useState(plan.frequencyValue),
    [nextDate, setNextDate] = useState(plan.nextDueDate);
  const [dates, setDates] = useState(plan.fixedDates ?? []);
  const [checklist, setChecklist] = useState<Item[]>(() =>
    Array.isArray(plan.checklist) ? plan.checklist.map((x) => ({ ...x })) : [],
  );
  const [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false),
    generation = getSessionGeneration();
  const fixed = plan.scheduleMode === "FIXED_DATES";
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date());
  function update(index: number, patch: Partial<Item>) {
    setChecklist((old) =>
      old.map((x, i) => (i === index ? { ...x, ...patch } : x)),
    );
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    onBusy(true);
    setError("");
    try {
      await api.maintenance("/maintenance-plans/" + plan.id, {
        method: "PATCH",
        body: {
          name: name.trim(),
          description: description.trim() || null,
          expectedUpdatedAt: plan.updatedAt,
          reason: reason.trim(),
          checklist: checklist.map(
            ({
              id,
              title,
              action,
              instructions,
              required,
              allowNotApplicable,
            }) => ({
              id,
              title: title.trim(),
              action,
              instructions: instructions?.trim() || "",
              required,
              allowNotApplicable,
            }),
          ),
          ...(fixed
            ? JSON.stringify(dates) !== JSON.stringify(plan.fixedDates)
              ? { fixedDates: dates }
              : {}
            : {
                nextDueDate: nextDate,
                frequencyUnit: unit,
                frequencyValue: frequency,
              }),
        },
      });
      if (generation === getSessionGeneration()) onSaved();
    } catch (e) {
      if (generation === getSessionGeneration()) setError(errorText(e));
    } finally {
      lock.current = false;
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="maintenance-adjust-form">
      <fieldset disabled={busy} className="management-editor-fields">
        <p className="maintenance-adjust-summary">
          Giữ gói, số lần và thời hạn đã cam kết
          {plan.endDate
            ? " đến " + plan.endDate.split("-").reverse().join("/")
            : ""}
          . Công việc đã sinh giữ nguyên ngày, checklist và kết quả. Nội dung
          mới chỉ dùng cho các kỳ chưa sinh.
        </p>
        {error && (
          <p className="management-editor-error" role="alert">
            {error}
          </p>
        )}
        <label>
          Tên kế hoạch
          <input
            required
            maxLength={200}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Nội dung thực hiện
          <textarea
            rows={3}
            maxLength={10000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Phạm vi công việc, lưu ý vận hành trong gói hiện có"
          />
        </label>
        {fixed ? (
          <fieldset className="management-editor-fields">
            <legend>Các ngày bảo trì đã chốt</legend>
            {dates.map((date, index) => (
              <label className="maintenance-fixed-date" key={index}>
                <span>Lần {index + 1}</span>
                <input
                  aria-label={"Ngày bảo trì lần " + (index + 1)}
                  type="date"
                  required
                  min={
                    generatedDates.includes((plan.fixedDates ?? [])[index]) ||
                    (date === (plan.fixedDates ?? [])[index] && date < today)
                      ? undefined
                      : today
                  }
                  max={plan.endDate ?? undefined}
                  value={date}
                  disabled={generatedDates.includes(
                    (plan.fixedDates ?? [])[index],
                  )}
                  onChange={(e) =>
                    setDates((old) =>
                      old.map((x, i) => (i === index ? e.target.value : x)),
                    )
                  }
                />
                {generatedDates.includes((plan.fixedDates ?? [])[index]) && (
                  <small>Đã sinh việc</small>
                )}
              </label>
            ))}
          </fieldset>
        ) : (
          <div className="management-editor-grid">
            <label>
              Chu kỳ đang áp dụng
              <select
                disabled={!!(plan.commitmentId || plan.policyVersionId)}
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
              >
                <option value="DAY">Ngày</option>
                <option value="WEEK">Tuần</option>
                <option value="MONTH">Tháng</option>
                <option value="YEAR">Năm</option>
              </select>
            </label>
            <label>
              Số chu kỳ
              <input
                disabled={!!(plan.commitmentId || plan.policyVersionId)}
                type="number"
                min={1}
                max={10000}
                required
                value={frequency}
                onChange={(e) => setFrequency(Number(e.target.value))}
              />
            </label>
            <label>
              Ngày đến hạn tiếp theo
              <input
                type="date"
                required
                min={
                  nextDate === plan.nextDueDate && nextDate < today
                    ? undefined
                    : today
                }
                max={plan.endDate ?? undefined}
                value={nextDate}
                onChange={(e) => setNextDate(e.target.value)}
              />
            </label>
          </div>
        )}
        <section
          className="management-editor-fields"
          aria-label="Nội dung checklist bảo trì"
        >
          <h3>Checklist cho kỳ chưa sinh</h3>
          {checklist.map((item, index) => (
            <div className="maintenance-checklist-item" key={item.id}>
              <div className="management-editor-grid">
                <label>
                  Công việc {index + 1}
                  <input
                    required
                    maxLength={200}
                    value={item.title}
                    onChange={(e) => update(index, { title: e.target.value })}
                  />
                </label>
                <label>
                  Loại thao tác
                  <select
                    value={item.action}
                    onChange={(e) => update(index, { action: e.target.value })}
                  >
                    {Object.entries(actions).map(([code, label]) => (
                      <option key={code} value={code}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                Hướng dẫn
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={item.instructions ?? ""}
                  onChange={(e) =>
                    update(index, { instructions: e.target.value })
                  }
                />
              </label>
              <div className="maintenance-checklist-flags">
                <label>
                  <input
                    type="checkbox"
                    checked={item.required}
                    onChange={(e) =>
                      update(index, { required: e.target.checked })
                    }
                  />
                  Bắt buộc thực hiện
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={item.allowNotApplicable}
                    onChange={(e) =>
                      update(index, { allowNotApplicable: e.target.checked })
                    }
                  />
                  Cho phép ghi không áp dụng
                </label>
                <button
                  type="button"
                  className="ws-button ws-button--secondary"
                  onClick={() =>
                    setChecklist((old) => old.filter((_, i) => i !== index))
                  }
                >
                  <Trash2 size={14} />
                  Xóa mục
                </button>
              </div>
            </div>
          ))}
          <button
            type="button"
            className="ws-button ws-button--secondary"
            disabled={checklist.length >= 100}
            onClick={() =>
              setChecklist((old) => [
                ...old,
                {
                  id: crypto.randomUUID(),
                  title: "",
                  action: "INSPECT",
                  instructions: "",
                  required: true,
                  allowNotApplicable: false,
                },
              ])
            }
          >
            <Plus size={14} />
            Thêm công việc
          </button>
        </section>
        <label>
          Lý do điều chỉnh
          <textarea
            required
            rows={2}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Lý do được lưu trong lịch sử bảo trì"
          />
        </label>
        <div className="management-editor-actions">
          <button
            type="button"
            className="ws-button ws-button--secondary"
            onClick={close}
          >
            Hủy
          </button>
          <button className="ws-button">
            {busy ? "Đang lưu…" : "Lưu điều chỉnh"}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
