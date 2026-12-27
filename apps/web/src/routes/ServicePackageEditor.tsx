import { maintenanceLabel } from "../features/equipment/maintenance-label";
import { useRef, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AdminDialog } from "./administration-ui";
import { errorText } from "./registration-data";
import { getSessionGeneration } from "../auth/session";
import {
  packageCadence,
  resizePackagePlans,
  assignPackageVisit,
  packagePlanError,
  type ServicePackageBody,
  type PackageWorkPlan,
} from "../features/equipment/maintenance-package-form";

type ExistingPackage = {
  code: string;
  revision: number;
  body: ServicePackageBody;
};
const newTask = () => ({
  id: crypto.randomUUID(),
  title: "",
  action: "INSPECT",
  instructions: "",
  required: true,
  allowNotApplicable: false,
});
const newPlan = (visits: number[] = []): PackageWorkPlan => ({
  id: crypto.randomUUID(),
  name: "",
  occurrences: visits,
  checklist: [newTask()],
});
const initial = (): ServicePackageBody => ({
  name: "",
  durationMonths: 12,
  frequencyUnit: "MONTH",
  frequencyValue: 3,
  occurrenceCount: 4,
  price: "0",
  currency: "VND",
  plans: [{ ...newPlan([1, 2, 3, 4]), name: "Bảo trì định kỳ" }],
});

export function ServicePackageEditor({
  modelName,
  existing,
  close,
  save,
}: {
  modelName: string;
  existing?: ExistingPackage;
  close: () => void;
  save: (input: {
    code: string;
    expectedRevision: number;
    body: ServicePackageBody;
  }) => Promise<void>;
}) {
  const [code, setCode] = useState(existing?.code ?? "");
  const [body, setBody] = useState<ServicePackageBody>(() =>
    existing ? { ...structuredClone(existing.body), name: maintenanceLabel(existing.body.name) } : initial(),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const submitting = useRef(false);
  const generation = getSessionGeneration();
  const original =
    existing &&
    packageCadence(
      existing.body.durationMonths,
      existing.body.frequencyValue,
      existing.body.frequencyUnit,
    );
  // Historical day/week or custom-count commitments must not change during a price/checklist revision.
  const keepExistingCadence =
    !!existing &&
    (!!original?.error || original?.count !== existing.body.occurrenceCount);
  const cadence = packageCadence(
    body.durationMonths,
    body.frequencyValue,
    body.frequencyUnit,
  );
  const count = keepExistingCadence ? body.occurrenceCount : cadence.count;
  const visits = Array.from({ length: count }, (_, i) => i + 1);
  function schedule(patch: Partial<ServicePackageBody>) {
    setError("");
    setBody((current) => {
      const next = { ...current, ...patch };
      const calculated = packageCadence(
        next.durationMonths,
        next.frequencyValue,
        next.frequencyUnit,
      );
      return {
        ...next,
        occurrenceCount: calculated.count,
        plans: calculated.error
          ? current.plans
          : resizePackagePlans(current.plans, calculated.count),
      };
    });
  }
  function changePlan(id: string, patch: Partial<PackageWorkPlan>) {
    setBody((current) => ({
      ...current,
      plans: current.plans.map((plan) =>
        plan.id === id ? { ...plan, ...patch } : plan,
      ),
    }));
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    const problem =
      (!keepExistingCadence && cadence.error) ||
      packagePlanError(body.plans, count);
    if (problem) {
      setError(problem);
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await save({
        code,
        expectedRevision: existing?.revision ?? 0,
        body: { ...body, occurrenceCount: count },
      });
      if (generation === getSessionGeneration()) close();
    } catch (cause) {
      if (generation === getSessionGeneration()) setError(errorText(cause));
    } finally {
      submitting.current = false;
      if (generation === getSessionGeneration()) setBusy(false);
    }
  }
  return (
    <AdminDialog
      title={
        existing ? `Phiên bản mới của ${existing.code}` : "Tạo gói bảo trì"
      }
      close={close}
      busy={busy}
      className="service-catalogue-dialog service-package-dialog"
    >
      <form
        onSubmit={submit}
        className="service-package-form service-package-editor"
        aria-label="Cấu hình gói bảo trì"
        aria-busy={busy}
      >
        <div className="service-catalogue-dialog__body">
          <p className="service-catalogue-hint">
            Áp dụng cho model <strong>{modelName}</strong>. Giá là tổng tiền cho
            toàn bộ gói của một thiết bị.
          </p>
          <fieldset disabled={busy} className="service-package-editor__fields">
            <legend>Thông tin gói</legend>
            <label>
              Mã gói
              <input
                required
                maxLength={100}
                pattern="[A-Za-z0-9][A-Za-z0-9._-]{0,99}"
                value={code}
                readOnly={!!existing}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
              <small className="service-catalogue-hint">
                Ví dụ: BT-TIVI-3T. Mã giữ nguyên khi tạo phiên bản mới.
              </small>
            </label>
            <label>
              Tên gói
              <input
                required
                maxLength={200}
                value={body.name}
                placeholder="Ví dụ: Chăm sóc tivi trong 12 tháng"
                onChange={(e) => setBody({ ...body, name: e.target.value })}
              />
            </label>
            <label>
              Thời hạn gói (tháng)
              <input
                required
                type="number"
                min={1}
                max={120}
                value={body.durationMonths}
                disabled={keepExistingCadence}
                onChange={(e) =>
                  schedule({ durationMonths: Number(e.target.value) })
                }
              />
            </label>
            <label>
              Giá trọn gói (VND/thiết bị)
              <input
                required
                inputMode="numeric"
                pattern="[0-9]{1,12}"
                value={body.price}
                onChange={(e) => setBody({ ...body, price: e.target.value })}
              />
              <small className="service-catalogue-hint">
                Tổng tiền cho {count} lần bảo trì
              </small>
            </label>
            <div className="service-package-editor__cadence">
              <span id="package-cadence-label">Tần suất bảo trì</span>
              <div
                className="service-package-cycle"
                role="group"
                aria-labelledby="package-cadence-label"
              >
                <span>Mỗi</span>
                <input
                  aria-label="Khoảng cách giữa hai lần bảo trì"
                  required
                  type="number"
                  min={1}
                  max={10000}
                  value={body.frequencyValue}
                  disabled={keepExistingCadence}
                  onChange={(e) =>
                    schedule({ frequencyValue: Number(e.target.value) })
                  }
                />
                <select
                  aria-label="Đơn vị chu kỳ bảo trì"
                  value={body.frequencyUnit}
                  disabled={keepExistingCadence}
                  onChange={(e) => schedule({ frequencyUnit: e.target.value })}
                >
                  <option value="MONTH">tháng</option>
                  <option value="YEAR">năm</option>
                  {keepExistingCadence && body.frequencyUnit === "WEEK" && (
                    <option value="WEEK">tuần</option>
                  )}
                  {keepExistingCadence && body.frequencyUnit === "DAY" && (
                    <option value="DAY">ngày</option>
                  )}
                </select>
                <span>một lần</span>
              </div>
              <small className="service-catalogue-hint">
                Lần đầu sau một chu kỳ kể từ ngày bàn giao. Không tính một lần
                ngay khi bàn giao.
              </small>
            </div>
          </fieldset>
          {!keepExistingCadence && cadence.error && (
            <p className="m1-error" role="alert">
              {cadence.error}
            </p>
          )}
          {keepExistingCadence && (
            <p className="service-catalogue-hint">
              Lịch của phiên bản hiện có được giữ khi sửa giá hoặc công việc.
              Tạo gói mới để sử dụng lịch tháng/năm tự tính.
            </p>
          )}
          <fieldset disabled={busy} className="service-package-editor__plans">
            <legend>Kế hoạch công việc</legend>
            <p className="service-catalogue-hint">
              Một kế hoạch có thể dùng cho nhiều lần. Chọn một lần ở kế hoạch
              khác sẽ chuyển lần đó sang kế hoạch mới.
            </p>
            {body.plans.map((plan, index) => (
              <fieldset key={plan.id} className="service-package-editor__plan">
                <legend>Kế hoạch {index + 1}</legend>
                <div className="service-package-plan-heading">
                  <label>
                    Tên kế hoạch
                    <input
                      required
                      maxLength={200}
                      value={plan.name}
                      placeholder="Ví dụ: Kiểm tra cơ bản"
                      onChange={(e) =>
                        changePlan(plan.id, { name: e.target.value })
                      }
                    />
                  </label>
                  <button
                    className="ws-button ws-button--danger"
                    type="button"
                    disabled={body.plans.length === 1}
                    onClick={() =>
                      setBody((current) => ({
                        ...current,
                        plans: resizePackagePlans(
                          current.plans.filter((p) => p.id !== plan.id),
                          count,
                        ),
                      }))
                    }
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    Bỏ kế hoạch
                  </button>
                </div>
                <div
                  className="service-package-visits"
                  role="group"
                  aria-label={`Lần áp dụng cho kế hoạch ${index + 1}`}
                >
                  <span>Áp dụng cho các lần bảo trì</span>
                  <div>
                    {visits.map((n) => (
                      <label className="service-package-visit" key={n}>
                        <input
                          type="checkbox"
                          checked={plan.occurrences.includes(n)}
                          onChange={(e) =>
                            setBody((current) => ({
                              ...current,
                              plans: assignPackageVisit(
                                current.plans,
                                plan.id,
                                n,
                                e.target.checked,
                              ),
                            }))
                          }
                        />
                        <span>
                          Lần {n}
                          {!keepExistingCadence && (
                            <small>tháng {cadence.offsets[n - 1]}</small>
                          )}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
                {plan.checklist.map((task, n) => (
                  <div className="service-package-checklist" key={task.id}>
                    <label>
                      Công việc {n + 1}
                      <input
                        required
                        maxLength={200}
                        value={task.title}
                        placeholder="Ví dụ: Vệ sinh, kiểm tra nguồn điện"
                        onChange={(e) =>
                          changePlan(plan.id, {
                            checklist: plan.checklist.map((t) =>
                              t.id === task.id
                                ? { ...t, title: e.target.value }
                                : t,
                            ),
                          })
                        }
                      />
                    </label>
                    <label>
                      Hướng dẫn thực hiện
                      <textarea
                        maxLength={2000}
                        value={task.instructions}
                        placeholder="Các bước thực hiện và kết quả cần ghi nhận"
                        onChange={(e) =>
                          changePlan(plan.id, {
                            checklist: plan.checklist.map((t) =>
                              t.id === task.id
                                ? { ...t, instructions: e.target.value }
                                : t,
                            ),
                          })
                        }
                      />
                    </label>
                    <button
                      type="button"
                      className="ws-button ws-button--danger"
                      disabled={plan.checklist.length === 1}
                      onClick={() =>
                        changePlan(plan.id, {
                          checklist: plan.checklist.filter(
                            (t) => t.id !== task.id,
                          ),
                        })
                      }
                    >
                      Bỏ công việc
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="ws-button ws-button--secondary"
                  onClick={() =>
                    changePlan(plan.id, {
                      checklist: [...plan.checklist, newTask()],
                    })
                  }
                >
                  <Plus size={15} aria-hidden="true" />
                  Thêm công việc
                </button>
              </fieldset>
            ))}
            <button
              type="button"
              className="ws-button ws-button--secondary"
              onClick={() =>
                setBody((current) => ({
                  ...current,
                  plans: [...current.plans, newPlan()],
                }))
              }
            >
              <Plus size={15} aria-hidden="true" />
              Thêm kế hoạch công việc
            </button>
          </fieldset>
        </div>
        <div className="service-package-editor__bottom">
          {error && (
            <p role="alert" className="m1-error">
              {error}
            </p>
          )}
          <footer className="service-catalogue-dialog__footer service-catalogue-actions">
            <button
              type="button"
              className="ws-button ws-button--secondary"
              disabled={busy}
              onClick={close}
            >
              Hủy
            </button>
            <button
              type="submit"
              className="ws-button"
              disabled={busy || (!keepExistingCadence && !!cadence.error)}
            >
              {busy
                ? "Đang lưu…"
                : existing
                  ? "Lưu phiên bản mới"
                  : "Tạo gói bảo trì"}
            </button>
          </footer>
        </div>
      </form>
    </AdminDialog>
  );
}
