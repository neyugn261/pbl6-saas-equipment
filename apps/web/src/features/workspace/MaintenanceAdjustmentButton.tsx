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
  compact = false,
}: {
  compact?: boolean;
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
        className={
          compact
            ? "ws-button ws-button--secondary maintenance-adjust-trigger"
            : "ws-button ws-button--secondary"
        }
        aria-haspopup="dialog"
        title="Điều chỉnh lịch và nội dung bảo trì"
        onClick={() => setOpen(true)}
      >
        <CalendarDays size={compact ? 14 : 16} aria-hidden="true" />
        {compact ? "Điều chỉnh" : "Điều chỉnh lịch & nội dung"}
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
function adjustmentError(message: string) {
  return message.startsWith("404")
    ? "Không tìm thấy kế hoạch trong phạm vi được phép. Hãy kiểm tra chi nhánh phụ trách hoặc làm mới danh sách."
    : message;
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
  const [revision, reload] = useState(0);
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
    revision,
  );
  const id =
    planId ||
    selected ||
    plans.value?.items.find((x) => x.status !== "INACTIVE")?.id ||
    plans.value?.items[0]?.id;
  const context = useDirectory<{ plan: Plan; generatedDates: string[] }>(
    "maintenance",
    id ? "/maintenance-plans/" + id + "/adjustment-context" : null,
    revision,
  );
  const loading = plans.loading || context.loading;
  return (
    <AdminDialog
      title="Điều chỉnh kế hoạch bảo trì"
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
          <div className="maintenance-adjust-error">
            <p className="management-editor-error" role="alert">
              {adjustmentError(plans.error || context.error)}
            </p>
            <button
              className="ws-button ws-button--secondary"
              type="button"
              onClick={() => reload((v) => v + 1)}
            >
              Thử lại
            </button>
          </div>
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
      if (generation === getSessionGeneration())
        setError(adjustmentError(errorText(e)));
    } finally {
      lock.current = false;
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <form
      onSubmit={save}
      className="maintenance-adjust-form"
      onInvalidCapture={(event) => {
        const panel = (event.target as HTMLElement).closest("details");
        if (panel) panel.open = true;
      }}
    >
      <div className="management-editor-fields maintenance-adjust-layout">
        <p className="maintenance-adjust-summary">
          Thay đổi chỉ áp dụng cho các kỳ chưa tạo công việc. Giữ nguyên số lần
          và thời hạn đã cam kết
          {plan.endDate
            ? " đến " + plan.endDate.split("-").reverse().join("/")
            : ""}
          .
        </p>
        <div className="maintenance-adjust-columns">
          <section
            className="maintenance-adjust-info"
            aria-label="Thông tin và lịch bảo trì"
          >
            <fieldset disabled={busy} className="management-editor-fields">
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
                  rows={2}
                  maxLength={10000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Phạm vi công việc, lưu ý vận hành trong gói hiện có"
                />
              </label>
              {fixed ? (
                <fieldset className="management-editor-fields maintenance-adjust-dates">
                  <legend>Lịch bảo trì · {dates.length} kỳ</legend>
                  {dates.map((date, index) => (
                    <label className="maintenance-fixed-date" key={index}>
                      <span>
                        Kỳ {index + 1}
                        {generatedDates.includes(
                          (plan.fixedDates ?? [])[index],
                        ) && <small>Đã tạo việc</small>}
                      </span>
                      <input
                        aria-label={"Ngày bảo trì lần " + (index + 1)}
                        type="date"
                        required
                        min={
                          generatedDates.includes(
                            (plan.fixedDates ?? [])[index],
                          ) ||
                          (date === (plan.fixedDates ?? [])[index] &&
                            date < today)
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
                            old.map((x, i) =>
                              i === index ? e.target.value : x,
                            ),
                          )
                        }
                      />
                    </label>
                  ))}
                </fieldset>
              ) : (
                <div className="management-editor-grid maintenance-adjust-cycle">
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
            </fieldset>
          </section>
          <section
            className="maintenance-adjust-items"
            aria-label="Nội dung checklist bảo trì"
          >
            <fieldset disabled={busy} className="management-editor-fields">
              <h3>Hạng mục bảo trì ({checklist.length})</h3>
              {checklist.map((item, index) => (
                <details
                  className="maintenance-checklist-item"
                  key={item.id}
                  open={
                    !plan.checklist?.some((original) => original.id === item.id)
                  }
                >
                  <summary>
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <strong>{item.title || "Hạng mục mới"}</strong>
                    <small>{actions[item.action] ?? item.action}</small>
                  </summary>
                  <div className="maintenance-checklist-editor">
                    <div className="management-editor-grid">
                      <label>
                        Công việc {index + 1}
                        <input
                          required
                          maxLength={200}
                          value={item.title}
                          onChange={(e) =>
                            update(index, { title: e.target.value })
                          }
                        />
                      </label>
                      <label>
                        Loại thao tác
                        <select
                          value={item.action}
                          onChange={(e) =>
                            update(index, { action: e.target.value })
                          }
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
                            update(index, {
                              allowNotApplicable: e.target.checked,
                            })
                          }
                        />
                        Cho phép ghi không áp dụng
                      </label>
                      <button
                        type="button"
                        className="ws-button ws-button--secondary"
                        onClick={() =>
                          setChecklist((old) =>
                            old.filter((_, i) => i !== index),
                          )
                        }
                      >
                        <Trash2 size={14} />
                        Xóa mục
                      </button>
                    </div>
                  </div>
                </details>
              ))}
              <button
                type="button"
                className="ws-button ws-button--secondary"
                disabled={checklist.length >= 60}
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
            </fieldset>
          </section>
        </div>
      </div>
      <footer className="maintenance-adjust-footer">
        {error && (
          <p className="management-editor-error" role="alert">
            {error}
          </p>
        )}
        <div className="management-editor-actions">
          <button
            type="button"
            disabled={busy}
            className="ws-button ws-button--secondary"
            onClick={close}
          >
            Hủy
          </button>
          <button type="submit" disabled={busy} className="ws-button">
            {busy ? "Đang lưu…" : "Lưu điều chỉnh"}
          </button>
        </div>
      </footer>
    </form>
  );
}
