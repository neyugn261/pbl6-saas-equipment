import { maintenanceLabel } from "../equipment/maintenance-label";
import { useState } from "react";
import MaintenanceAdjustmentButton from './MaintenanceAdjustmentButton';
import { Link } from "react-router-dom";
import { CalendarDays, CheckCircle2, Info, Layers, Wrench } from "lucide-react";
import { api } from "../../api/client";
import { useSession } from "../../auth/session";
import type { Page } from "../../types/domain";
import { serviceLabels } from "./service-detail-data";
import {
  Badge,
  DataState,
  EmptyState,
} from "./WorkspaceUI";
import {
  asRow,
  formatDate,
  useWorkspaceData,
  value,
  type Row,
} from "./workspace-data";

export type ChecklistDraftItem = {
  id: string;
  title: string;
  action: string;
  instructions: string;
  required: boolean;
  allowNotApplicable: boolean;
};

export type PlanningQueueItem = {
  packageCode?: string | null;
  packageRevision?: string | null;
  batchCode?: string | null;
  batchGroupKey?: string;
  registrationId: string;
  equipmentId: string;
  assetCode: string | null;
  serialNumber: string | null;
  equipmentName: string | null;
  modelId: string | null;
  modelCode: string | null;
  modelName: string | null;
  customerId: string;
  customerName: string | null;
  customerSiteId: string | null;
  customerSiteName: string | null;
  branchId: string | null;
  branchName: string | null;
  handoverPhase: string;
  handoverCompleted: boolean;
  effectiveDate: string | null;
  endDate: string | null;
  warrantyEndDate: string | null;
  maintenanceStatus: string | null;
  maintenanceCount: number | null;
  fixedDates: string[];
  frequencyUnit: string | null;
  frequencyValue: number | null;
  scope: string | null;
  documentNo: string | null;
  appendix: string | null;
  planningState:
    | "NO_PACKAGE"
    | "MISSING_COMMITMENT"
    | "WAITING_PLANNING"
    | "PREPARED"
    | "ACTIVE"
    | "INACTIVE";
  planCount: number;
  plans: Row[];
};

export type PlanningQueueResponse = {
  items: PlanningQueueItem[];
  total: number;
  page: number;
  pageSize: number;
  groupTotal?: number;
  groups?: { key: string; batchCode: string | null; modelName: string | null; customerId: string; count: number; items: PlanningQueueItem[] }[];
  counts?: {
    waitingPlanning: number;
    prepared: number;
    missingCommitment: number;
    active: number;
  };
};

type PreviewItem = {
  planName?: string;
  checklist?: ChecklistDraftItem[];
  equipmentId: string;
  assetCode: string | null;
  serialNumber: string | null;
  handoverCompleted: boolean;
  effectiveDate: string | null;
  endDate: string | null;
  expectedPlanStatus: "ACTIVE" | "AWAITING_HANDOVER";
  occurrences: string[];
  errorCode: string | null;
  error: string | null;
};

type PreviewResponse = {
  branchId: string;
  scheduleMode: "RECURRING" | "FIXED_DATES";
  valid: boolean;
  items: PreviewItem[];
};

const CHECKLIST_ACTION_OPTIONS = [
  "SAFETY_CHECK",
  "INSPECT",
  "MEASURE",
  "CLEAN",
  "LUBRICATE",
  "TIGHTEN",
  "ADJUST",
  "CALIBRATE",
  "REPLACE",
  "TEST",
] as const;

const handoverPhaseLabels: Record<string, string> = {
  EXPECTED: "Dự kiến giao",
  WAITING_RECIPIENT: "Chờ tài khoản nhận",
  WAITING_HANDOVER: "Chờ khách xác nhận",
  COMPLETED: "Đã hoàn tất bàn giao",
};

function newChecklistItem(): ChecklistDraftItem {
  return {
    id: crypto.randomUUID(),
    title: "",
    action: "INSPECT",
    instructions: "",
    required: true,
    allowNotApplicable: false,
  };
}

function defaultFirstDue(effectiveDate: string | null) {
  if (effectiveDate) return effectiveDate;
  return new Date().toISOString().slice(0, 10);
}

export function MaintenancePlanBuilderModal({
  targets,
  onClose,
  onCommitted,
}: {
  targets: PlanningQueueItem[];
  onClose: () => void;
  onCommitted: (count: number) => void;
}) {
  const branchesState = useWorkspaceData<Page<Row>>(
    "organization",
    "/branches?page=1&pageSize=100&status=ACTIVE",
    0,
  );
  const branches = branchesState.data?.items ?? [];

  const first = targets[0];
  const frozenPackage = !!first?.packageCode;
  const sharedModelId =
    targets.every((t) => t.modelId && t.modelId === first?.modelId)
      ? first?.modelId
      : null;

  const modelRevisionsState = useWorkspaceData<Page<Row>>(
    "maintenance",
    sharedModelId && !first?.batchCode
      ? `/equipment-models/${sharedModelId}/maintenance-profiles?page=1&pageSize=50`
      : null,
    0,
  );
  const publishedRevisions = (modelRevisionsState.data?.items ?? []).filter(
    (r) => r.status === "PUBLISHED",
  );

  const hasCommitmentFixedDates = first?.fixedDates?.length > 0;
  const [branchId, setBranchId] = useState(first?.branchId ?? "");
  const effectiveBranchId =
    branchId || (branches[0]?.id ? String(branches[0].id) : "");
  const [sourceMode, setSourceMode] = useState<
    "CUSTOM_COMMITMENT" | "MODEL_POLICY"
  >("CUSTOM_COMMITMENT");
  const [selectedRevisionId, setSelectedRevisionId] = useState("");
  const [name, setName] = useState(
    maintenanceLabel(first?.scope?.trim() ?? "") ||
      `Bảo trì định kỳ ${first?.modelName ?? first?.equipmentName ?? ""}`.trim(),
  );
  const [description, setDescription] = useState(maintenanceLabel(first?.scope ?? ""));
  const [scheduleMode, setScheduleMode] = useState<"RECURRING" | "FIXED_DATES">(
    hasCommitmentFixedDates ? "FIXED_DATES" : "RECURRING",
  );
  const [frequencyUnit, setFrequencyUnit] = useState<
    "DAY" | "WEEK" | "MONTH" | "YEAR"
  >(
    first?.frequencyUnit &&
      ["DAY", "WEEK", "MONTH", "YEAR"].includes(first.frequencyUnit)
      ? (first.frequencyUnit as "DAY" | "WEEK" | "MONTH" | "YEAR")
      : "MONTH",
  );
  const [frequencyValue, setFrequencyValue] = useState(
    first?.frequencyValue && first.frequencyValue > 0 ? first.frequencyValue : 6,
  );
  const [firstDueDate, setFirstDueDate] = useState(
    first?.batchCode ? "" : defaultFirstDue(first?.effectiveDate ?? null),
  );
  const [termMode, setTermMode] = useState<
    "UNLIMITED" | "YEARS" | "WARRANTY_END"
  >("UNLIMITED");
  const [termYears, setTermYears] = useState(1);
  const [maxOccurrences, setMaxOccurrences] = useState<string>(
    first?.maintenanceCount ? String(first.maintenanceCount) : "",
  );
  const [fixedDatesText, setFixedDatesText] = useState(
    first?.fixedDates?.join("; ") ?? "",
  );
  const [checklist, setChecklist] = useState<ChecklistDraftItem[]>([
    {
      ...newChecklistItem(),
      title: "Kiểm tra tổng thể & chạy thử",
      action: "INSPECT",
      instructions: "Kiểm tra tình trạng vận hành theo tiêu chuẩn thiết bị",
    },
  ]);

  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function applyRevision(revisionId: string) {
    setSelectedRevisionId(revisionId);
    setPreview(null);
    const rev = publishedRevisions.find((r) => String(r.id) === revisionId);
    const body = asRow(rev?.body);
    const rules = Array.isArray(body.rules) ? (body.rules as Row[]) : [];
    const rule = rules[0];
    if (!rule) return;
    setName(maintenanceLabel(String(rule.name ?? body.name ?? name)));
    if (body.terms) setDescription(String(body.terms));
    if (
      rule.frequencyUnit &&
      ["DAY", "WEEK", "MONTH", "YEAR"].includes(String(rule.frequencyUnit))
    ) {
      setFrequencyUnit(
        rule.frequencyUnit as "DAY" | "WEEK" | "MONTH" | "YEAR",
      );
    }
    if (typeof rule.frequencyValue === "number") {
      setFrequencyValue(rule.frequencyValue);
    }
    const term = asRow(rule.term);
    if (term.mode === "YEARS" && typeof term.years === "number") {
      setTermMode("YEARS");
      setTermYears(term.years);
    } else if (term.mode === "WARRANTY_END") {
      setTermMode("WARRANTY_END");
    } else {
      setTermMode("UNLIMITED");
    }
    if (Array.isArray(rule.checklist) && rule.checklist.length > 0) {
      setChecklist(
        (rule.checklist as Row[]).map((c) => ({
          id: String(c.id ?? crypto.randomUUID()),
          title: String(c.title ?? ""),
          action: String(c.action ?? "INSPECT"),
          instructions: String(c.instructions ?? ""),
          required: Boolean(c.required ?? true),
          allowNotApplicable: Boolean(c.allowNotApplicable ?? false),
        })),
      );
    }
  }

  function buildPayload() {
    const parsedFixed = fixedDatesText
      .split(/[,;\n\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedMax = maxOccurrences.trim()
      ? Number(maxOccurrences.trim())
      : undefined;

    return {
      items: targets.map((t) => ({
        equipmentId: t.equipmentId,
        registrationId: t.registrationId,
      })),
      branchId: effectiveBranchId,
      ...(first?.batchCode ? { useImportedSchedule: true, batchGroupKey: first.batchGroupKey } : {}),
      sourceMode,
      ...(sourceMode === "MODEL_POLICY" && selectedRevisionId
        ? { modelPolicyRevisionId: selectedRevisionId }
        : {}),
      scheduleMode,
      name: name.trim(),
      description: description.trim() || undefined,
      ...(scheduleMode === "RECURRING"
        ? {
            frequencyUnit,
            frequencyValue: Number(frequencyValue),
            firstDueDate,
            termMode,
            ...(termMode === "YEARS" ? { termYears: Number(termYears) } : {}),
            ...(parsedMax ? { maxOccurrences: parsedMax } : {}),
          }
        : {
            fixedDates: parsedFixed,
            termMode,
            ...(termMode === "YEARS" ? { termYears: Number(termYears) } : {}),
          }),
      checklist: frozenPackage ? [] : checklist.map((c) => ({
        id: c.id,
        title: c.title.trim() || "Hạng mục kiểm tra",
        action: c.action,
        instructions: c.instructions.trim(),
        required: c.required,
        allowNotApplicable: c.allowNotApplicable,
      })),
    };
  }

  async function runPreview() {
    setError("");
    setPreview(null);
    if (!effectiveBranchId) {
      setError("Vui lòng chọn chi nhánh phụ trách.");
      return;
    }
    setBusy(true);
    try {
      const res = await api.maintenance<PreviewResponse>("/planning/preview", {
        method: "POST",
        body: buildPayload(),
      });
      setPreview(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể xem trước lịch bảo trì.");
    } finally {
      setBusy(false);
    }
  }

  async function runCommit() {
    if (!preview?.valid || busy) return;
    setError("");
    setBusy(true);
    try {
      const res = await api.maintenance<{ committed: number }>("/planning/commit", {
        method: "POST",
        body: buildPayload(),
      });
      onCommitted(res.committed ?? targets.length);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể chốt kế hoạch bảo trì.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Lập & chốt lịch bảo trì (${targets.length} thiết bị)`}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        backgroundColor: "rgba(15, 23, 42, 0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        className="ws-card"
        style={{
          width: "100%",
          maxWidth: 820,
          maxHeight: "90vh",
          overflowY: "auto",
          padding: 20,
          backgroundColor: "#fff",
        }}
      >
        <div className="ws-toolbar" style={{ marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0 }}>
              Lập & chốt lịch bảo trì ({targets.length} thiết bị)
            </h2>
            <p style={{ margin: "4px 0 0", color: "var(--muted)" }}>
              Kiểm tra kỹ ngày hiệu lực, chu kỳ hoặc danh sách ngày cố định trước khi chốt lịch.
            </p>
          </div>
          <button
            type="button"
            className="ws-button ws-button--secondary"
            onClick={onClose}
            disabled={busy}
          >
            Đóng
          </button>
        </div>
        <div className="ws-stack">
        {first && (
          <div className="ws-help">
            <Info size={16} />
            <span>
              <strong>{first.batchCode ? `Cam kết lô ${first.batchCode}:` : "Cam kết tham khảo:"}</strong>{" "}
              {first.maintenanceCount
                ? `${first.maintenanceCount} lần`
                : "Chưa xác định số lần"}
              {first.fixedDates.length > 0
                ? ` · Ngày cố định: ${first.fixedDates.join(", ")}`
                : ""}
              {first.endDate ? ` · Hạn cam kết: ${formatDate(first.endDate)}` : ""}
            </span>
          </div>
        )}

        {first?.batchCode && <p className="ws-help">Số lần tính cho mỗi thiết bị. Lịch được ánh xạ từ cam kết của lô; chỉ bổ sung thông tin còn thiếu cho cả nhóm. Hệ thống tính theo ngày hiệu lực của từng serial.</p>}
        <div className="ws-form-grid">
          <label>
            Chi nhánh phụ trách *
            <select
              value={effectiveBranchId}
              onChange={(e) => {
                setBranchId(e.target.value);
                setPreview(null);
              }}
              disabled={busy}
            >
              <option value="">Chọn chi nhánh</option>
              {branches.map((b) => (
                <option key={String(b.id)} value={String(b.id)}>
                  {value(b.code)} · {value(b.name)}
                </option>
              ))}
            </select>
          </label>

          {!frozenPackage && <label>
            Nguồn cấu hình
            <select
              value={sourceMode}
              onChange={(e) => {
                setSourceMode(
                  e.target.value as "CUSTOM_COMMITMENT" | "MODEL_POLICY",
                );
                setPreview(null);
              }}
              disabled={busy}
            >
              <option value="CUSTOM_COMMITMENT">
                Từ điều khoản cam kết / Tùy chỉnh
              </option>
              {sharedModelId && publishedRevisions.length > 0 && (
                <option value="MODEL_POLICY">
                  Từ mẫu Model đã phát hành ({publishedRevisions.length})
                </option>
              )}
            </select>
          </label>}

          {sourceMode === "MODEL_POLICY" && publishedRevisions.length > 0 && (
            <label>
              Chọn mẫu Model
              <select
                value={selectedRevisionId}
                onChange={(e) => applyRevision(e.target.value)}
                disabled={busy}
              >
                <option value="">— Chọn phiên bản mẫu —</option>
                {publishedRevisions.map((r) => {
                  const body = asRow(r.body);
                  return (
                    <option key={String(r.id)} value={String(r.id)}>
                      v{String(r.revision)} · {maintenanceLabel(value(body.name, "Mẫu bảo trì"))}
                      {r.isDefault ? " (Mặc định)" : ""}
                    </option>
                  );
                })}
              </select>
            </label>
          )}

          {!frozenPackage && <label>
            Tên kế hoạch *
            <input
              required
              maxLength={200}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setPreview(null);
              }}
              disabled={busy}
            />
          </label>}

          {!frozenPackage && <label>
            Hình thức lịch
            <select
              value={scheduleMode}
              onChange={(e) => {
                setScheduleMode(e.target.value as "RECURRING" | "FIXED_DATES");
                setPreview(null);
              }}
              disabled={busy}
            >
              <option value="RECURRING">Định kỳ theo chu kỳ</option>
              <option value="FIXED_DATES">Theo danh sách ngày cố định</option>
            </select>
          </label>}
        </div>

        {frozenPackage ? <p className="ws-help">Gói {first.packageCode} · phiên bản {first.packageRevision}. Chu kỳ, giá và công việc từng kỳ được lấy từ gói đã chốt. Chọn chi nhánh rồi xem trước để hoàn tất cho cả nhóm.</p> : scheduleMode === "RECURRING" ? (
          <div className="ws-form-grid">
            <label>
              Ngày đến hạn đầu tiên *
              <input
                type="date"
                required
                value={firstDueDate}
                onChange={(e) => {
                  setFirstDueDate(e.target.value);
                  setPreview(null);
                }}
                disabled={busy}
              />
            </label>
            <label>
              Mỗi
              <input
                type="number"
                min={1}
                max={10000}
                value={frequencyValue}
                onChange={(e) => {
                  setFrequencyValue(Number(e.target.value) || 1);
                  setPreview(null);
                }}
                disabled={busy}
              />
            </label>
            <label>
              Đơn vị chu kỳ
              <select
                value={frequencyUnit}
                onChange={(e) => {
                  setFrequencyUnit(
                    e.target.value as "DAY" | "WEEK" | "MONTH" | "YEAR",
                  );
                  setPreview(null);
                }}
                disabled={busy}
              >
                <option value="DAY">Ngày</option>
                <option value="WEEK">Tuần</option>
                <option value="MONTH">Tháng</option>
                <option value="YEAR">Năm</option>
              </select>
            </label>
            <label>
              Giới hạn số kỳ (tùy chọn)
              <input
                type="number"
                min={1}
                max={2000}
                placeholder="VD: 2"
                value={maxOccurrences}
                onChange={(e) => {
                  setMaxOccurrences(e.target.value);
                  setPreview(null);
                }}
                disabled={busy}
              />
            </label>
            <label>
              Thời hạn gói
              <select
                value={termMode}
                onChange={(e) => {
                  setTermMode(
                    e.target.value as "UNLIMITED" | "YEARS" | "WARRANTY_END",
                  );
                  setPreview(null);
                }}
                disabled={busy}
              >
                <option value="UNLIMITED">Không giới hạn ngày kết thúc</option>
                <option value="YEARS">Theo số năm cam kết</option>
                <option value="WARRANTY_END">Kết thúc cùng hạn bảo hành</option>
              </select>
            </label>
            {termMode === "YEARS" && (
              <label>
                Số năm *
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={termYears}
                  onChange={(e) => {
                    setTermYears(Number(e.target.value) || 1);
                    setPreview(null);
                  }}
                  disabled={busy}
                />
              </label>
            )}
          </div>
        ) : (
          <label>
            Danh sách ngày bảo trì cố định (YYYY-MM-DD, cách nhau bởi dấu ; hoặc ,) *
            <textarea
              rows={3}
              placeholder="2026-12-01; 2027-06-01"
              value={fixedDatesText}
              onChange={(e) => {
                setFixedDatesText(e.target.value);
                setPreview(null);
              }}
              disabled={busy}
            />
          </label>
        )}

        {!frozenPackage && <div className="ws-stack">
          <div className="ws-toolbar">
            <strong>Checklist công việc ({checklist.length})</strong>
            <button
              type="button"
              className="ws-button ws-button--secondary"
              disabled={busy || checklist.length >= 60}
              onClick={() => {
                setChecklist([...checklist, newChecklistItem()]);
                setPreview(null);
              }}
            >
              + Thêm hạng mục
            </button>
          </div>
          {checklist.map((item, idx) => (
            <div key={item.id} className="ws-card" style={{ padding: 12 }}>
              <div className="ws-form-grid">
                <label>
                  Công việc #{idx + 1} *
                  <input
                    required
                    maxLength={200}
                    value={item.title}
                    onChange={(e) => {
                      setChecklist(
                        checklist.map((c, k) =>
                          k === idx ? { ...c, title: e.target.value } : c,
                        ),
                      );
                      setPreview(null);
                    }}
                    disabled={busy}
                  />
                </label>
                <label>
                  Hành động
                  <select
                    value={item.action}
                    onChange={(e) => {
                      setChecklist(
                        checklist.map((c, k) =>
                          k === idx ? { ...c, action: e.target.value } : c,
                        ),
                      );
                      setPreview(null);
                    }}
                    disabled={busy}
                  >
                    {CHECKLIST_ACTION_OPTIONS.map((a) => (
                      <option key={a} value={a}>
                        {serviceLabels[a] ?? a}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="ws-toolbar" style={{ marginTop: 8 }}>
                <input
                  style={{ flex: 1 }}
                  placeholder="Hướng dẫn thực hiện cho KTV"
                  maxLength={2000}
                  value={item.instructions}
                  onChange={(e) => {
                    setChecklist(
                      checklist.map((c, k) =>
                        k === idx ? { ...c, instructions: e.target.value } : c,
                      ),
                    );
                    setPreview(null);
                  }}
                  disabled={busy}
                />
                {checklist.length > 1 && (
                  <button
                    type="button"
                    className="ws-button ws-button--secondary"
                    disabled={busy}
                    onClick={() => {
                      setChecklist(checklist.filter((_, k) => k !== idx));
                      setPreview(null);
                    }}
                  >
                    Xóa
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        }
        {error && (
          <p className="m1-error" role="alert">
            {error}
          </p>
        )}

        {preview && (
          <div className="ws-card" style={{ padding: 12 }}>
            <h4>Kết quả xem trước theo từng serial</h4>
            <div className="ws-table-wrap">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>Mã TS / Serial</th>
                    <th>Bàn giao</th>
                    <th>Trạng thái sau chốt</th>
                    <th>Các kỳ dự kiến</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.items.map((row) => (
                    <tr key={`${row.equipmentId}:${row.planName ?? ''}`}>
                      <td>
                        <strong>{row.assetCode ?? "—"}</strong>
                        <small>{row.serialNumber ?? row.equipmentId}</small>
                        {row.planName && <small>{maintenanceLabel(row.planName)}</small>}
                        {row.checklist && <ul>{row.checklist.map(item => <li key={item.id}>{item.title}</li>)}</ul>}
                      </td>
                      <td>
                        {row.handoverCompleted ? "Đã hoàn tất" : "Đang chờ bàn giao"}
                      </td>
                      <td>
                        <Badge status={row.expectedPlanStatus} />
                      </td>
                      <td>
                        {row.error ? (
                          <span className="m1-error">{row.error}</span>
                        ) : row.occurrences.length > 0 ? (
                          row.occurrences.map((d) => formatDate(d)).join(", ")
                        ) : (
                          "Không có kỳ hợp lệ"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="ws-form-actions">
          <button
            type="button"
            className="ws-button ws-button--secondary"
            onClick={onClose}
            disabled={busy}
          >
            Hủy
          </button>
          <button
            type="button"
            className="ws-button ws-button--secondary"
            onClick={() => void runPreview()}
            disabled={busy || !effectiveBranchId}
          >
            {busy ? "Đang kiểm tra…" : "Xem trước từng serial"}
          </button>
          <button
            type="button"
            className="ws-button"
            onClick={() => void runCommit()}
            disabled={busy || !preview?.valid}
          >
            {busy ? "Đang chốt lịch…" : "Chốt lịch bảo trì"}
          </button>
        </div>
      </div>
      </div>
    </div>
  );
}

export function MaintenancePlanningPanel({
  initialSearch = "",
  initialPlanningState = "",
  onCommitted,
}: {
  initialSearch?: string;
  initialPlanningState?: string;
  onCommitted?: () => void;
}) {
  const { profile } = useSession();
  const [revision, setRevision] = useState(0);
  const [planningState, setPlanningState] = useState<string>(initialPlanningState);
  const [branchFilter, setBranchFilter] = useState<string>("");
  const [search, setSearch] = useState<string>(initialSearch);
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [builderTargets, setBuilderTargets] = useState<
    PlanningQueueItem[] | null
  >(null);
  const [notice, setNotice] = useState("");

  const canManage = profile?.roles.includes("SERVICE_MANAGER") ?? false;
  const branchesState = useWorkspaceData<Page<Row>>(
    "organization",
    "/branches?page=1&pageSize=100&status=ACTIVE",
    revision,
  );

  const params = new URLSearchParams({
    page: String(page),
    pageSize: "20",
  });
  if (planningState) params.set("planningState", planningState);
  if (branchFilter) params.set("branchId", branchFilter);
  if (search.trim()) params.set("q", search.trim());

  const queueState = useWorkspaceData<PlanningQueueResponse>(
    "maintenance",
    `/planning-queue?${params}`,
    revision,
  );

  const items = queueState.data?.items ?? [];
  const counts = queueState.data?.counts;
  const selectable = items.filter((item) => item.planningState === "WAITING_PLANNING");

  function toggleSelect(equipmentId: string) {
    setSelectedIds((prev) =>
      prev.includes(equipmentId)
        ? prev.filter((id) => id !== equipmentId)
        : [...prev, equipmentId],
    );
  }

  return (
    <div className="ws-stack">
      <div className="ws-stats">
        <div className="ws-stat">
          <div className="ws-stat-top">
            Có gói chưa lập
            <span className="ws-stat-icon">
              <Wrench size={17} />
            </span>
          </div>
          <strong>{counts?.waitingPlanning ?? "—"}</strong>
          <small>Sẵn sàng lập lịch từ cam kết</small>
        </div>
        <div className="ws-stat">
          <div className="ws-stat-top">
            Đã chuẩn bị (Chờ bàn giao)
            <span className="ws-stat-icon">
              <CalendarDays size={17} />
            </span>
          </div>
          <strong>{counts?.prepared ?? "—"}</strong>
          <small>Tự kích hoạt khi bàn giao hoàn tất</small>
        </div>
        <div className="ws-stat">
          <div className="ws-stat-top">
            Thiếu dữ liệu cam kết
            <span className="ws-stat-icon">
              <Info size={17} />
            </span>
          </div>
          <strong>{counts?.missingCommitment ?? "—"}</strong>
          <small>Cần đối chiếu quyền lợi ở Asset</small>
        </div>
        <div className="ws-stat ws-stat--green">
          <div className="ws-stat-top">
            Đang chạy
            <span className="ws-stat-icon">
              <Layers size={17} />
            </span>
          </div>
          <strong>{counts?.active ?? "—"}</strong>
          <small>Kế hoạch đang hoạt động</small>
        </div>
      </div>

      {notice && (
        <p className="ws-help" role="status">
          <CheckCircle2 size={17} />
          {notice}
        </p>
      )}

      <div className="ws-toolbar">
        <input
          type="search"
          placeholder="Tìm mã TS, serial, chứng từ…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <select
          aria-label="Lọc trạng thái lập lịch"
          value={planningState}
          onChange={(e) => {
            setPlanningState(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Cần xử lý (Chờ lập / Chuẩn bị / Thiếu cam kết)</option>
          <option value="WAITING_PLANNING">Có gói chưa lập</option>
          <option value="PREPARED">Đã chuẩn bị (Chờ bàn giao)</option>
          <option value="MISSING_COMMITMENT">Thiếu dữ liệu cam kết</option>
          <option value="ACTIVE">Đang chạy</option>
          <option value="ALL">Tất cả (gồm Không có gói)</option>
        </select>
        {profile?.roles.includes("TENANT_ADMIN") && (
          <select
            aria-label="Lọc chi nhánh phụ trách"
            value={branchFilter}
            onChange={(e) => {
              setBranchFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả chi nhánh</option>
            {(branchesState.data?.items ?? []).map((b) => (
              <option key={String(b.id)} value={String(b.id)}>
                {value(b.code)} · {value(b.name)}
              </option>
            ))}
          </select>
        )}
        {canManage && !queueState.data?.groups && selectedIds.length > 0 && (
          <button
            type="button"
            className="ws-button"
            onClick={() => {
              const chosen = items.filter((item) =>
                selectedIds.includes(item.equipmentId),
              );
              if (chosen.length > 0) setBuilderTargets(chosen);
            }}
          >
            Lập & chốt lịch ({selectedIds.length} máy)
          </button>
        )}
      </div>

      <DataState {...queueState} retry={() => setRevision((v) => v + 1)}>
        {queueState.data?.groups ? <BatchPlanningGroups groups={queueState.data.groups} canManage={canManage} open={setBuilderTargets} /> : <div className="ws-table-wrap">
          <table className="ws-table">
            <thead>
              <tr>
                {canManage && (
                  <th>
                    <input
                      type="checkbox"
                      aria-label="Chọn tất cả máy chờ lập lịch"
                      checked={
                        selectable.length > 0 &&
                        selectable.every((s) => selectedIds.includes(s.equipmentId))
                      }
                      onChange={(e) =>
                        setSelectedIds(
                          e.target.checked
                            ? selectable.map((s) => s.equipmentId)
                            : [],
                        )
                      }
                    />
                  </th>
                )}
                <th>THIẾT BỊ / SERIAL</th>
                <th>KHÁCH HÀNG & CƠ SỞ</th>
                <th>CHI NHÁNH</th>
                <th>CAM KẾT BẢO TRÌ</th>
                <th>BÀN GIAO</th>
                <th>TRẠNG THÁI LỊCH</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.equipmentId}>
                  {canManage && (
                    <td>
                      <input
                        type="checkbox"
                        disabled={item.planningState !== "WAITING_PLANNING"}
                        checked={selectedIds.includes(item.equipmentId)}
                        onChange={() => toggleSelect(item.equipmentId)}
                        aria-label={`Chọn thiết bị ${item.serialNumber ?? item.assetCode}`}
                      />
                    </td>
                  )}
                  <td>
                    <Link
                      className="ws-text-link"
                      to={`/app/equipment/${item.equipmentId}`}
                    >
                      <strong>{item.assetCode ?? "—"}</strong> ·{" "}
                      {item.serialNumber ?? item.equipmentId}
                    </Link>
                    <small>{item.modelName ?? item.equipmentName ?? "—"}</small>
                  </td>
                  <td>
                    <strong>{item.customerName ?? item.customerId}</strong>
                    <small>{item.customerSiteName ?? "—"}</small>
                  </td>
                  <td>{item.branchName ?? "Chưa phân bổ"}</td>
                  <td>
                    {item.maintenanceStatus === "NO"
                      ? "Không có gói bảo trì"
                      : item.maintenanceStatus === "UNKNOWN"
                        ? "Chưa rõ cam kết"
                        : item.fixedDates.length > 0
                          ? `Ngày cố định: ${item.fixedDates.join(", ")}`
                          : item.maintenanceCount
                            ? `${item.maintenanceCount} lần`
                            : "Có gói bảo trì"}
                    {item.documentNo && <small>CT: {item.documentNo}</small>}
                  </td>
                  <td>
                    {handoverPhaseLabels[item.handoverPhase] ??
                      item.handoverPhase}
                    {item.effectiveDate && (
                      <small>Hiệu lực: {formatDate(item.effectiveDate)}</small>
                    )}
                  </td>
                  <td>
                    <Badge status={item.planningState} />
                  </td>
                  <td>
                    {canManage && item.planningState === "WAITING_PLANNING" ? (
                      <button
                        type="button"
                        className="ws-button ws-button--secondary"
                        onClick={() => setBuilderTargets([item])}
                      >
                        Lập lịch
                      </button>
                    ) : (
                      <Link
                        className="ws-text-link"
                        to={`/app/equipment/${item.equipmentId}`}
                      >
                        Xem hồ sơ
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
        {!items.length && (
          <EmptyState
            title="Không có thiết bị phù hợp trong hàng đợi lập kế hoạch."
            description="Thiết bị có cam kết bảo trì từ workbook nhập sẽ xuất hiện tại đây."
          />
        )}
        <div className="ws-pagination">
          <span>
            Trang {page} · Tổng {queueState.data?.groupTotal ?? queueState.data?.total ?? 0} nhóm lô/model
          </span>
          <div>
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Trước
            </button>
            <button
              disabled={page * 20 >= (queueState.data?.groupTotal ?? queueState.data?.total ?? 0)}
              onClick={() => setPage((p) => p + 1)}
            >
              Sau
            </button>
          </div>
        </div>
      </DataState>

      {builderTargets && (
        <MaintenancePlanBuilderModal
          targets={builderTargets}
          onClose={() => setBuilderTargets(null)}
          onCommitted={(count) => {
            setBuilderTargets(null);
            setSelectedIds([]);
            setNotice(`Đã chốt lịch bảo trì thành công cho ${count} thiết bị.`);
            setRevision((v) => v + 1);
            onCommitted?.();
          }}
        />
      )}
    </div>
  );
}

export function EquipmentPlanningContextCard({
  equipmentId,
  onCommitted,
}: {
  equipmentId: string;
  onCommitted?: () => void;
}) {
  const { profile } = useSession();
  const [revision, setRevision] = useState(0);
  const [openBuilder, setOpenBuilder] = useState(false);

  const isStaff = profile?.userType === "TENANT_STAFF";
  const canManage = profile?.roles.includes("SERVICE_MANAGER") ?? false;

  const contextState = useWorkspaceData<
    {
      equipmentId: string;
      registrationId: string | null;
      planningState: PlanningQueueItem["planningState"];
      handoverCompleted: boolean;
      handoverPhase: string | null;
      branchId: string | null;
      branchName: string | null;
      commitment: {
        batchCode?: string | null;
        packageCode?: string | null;
        packageRevision?: string | null;
        price?: string | null;
        currency?: string | null;
        maintenanceStatus: string | null;
        maintenanceCount: number | null;
        fixedDates: string[];
        frequencyUnit: string | null;
        frequencyValue: number | null;
        effectiveDate: string | null;
        endDate: string | null;
        warrantyEndDate: string | null;
        scope: string | null;
        documentNo: string | null;
        appendix: string | null;
      };
      plans: Row[];
    }
  >(
    "maintenance",
    isStaff ? `/equipment/${equipmentId}/planning-context` : null,
    revision,
  );

  if (!isStaff || !contextState.data) return null;

  const ctx = contextState.data;
  const builderItem: PlanningQueueItem = {
    packageCode: ctx.commitment.packageCode,
    packageRevision: ctx.commitment.packageRevision,
    registrationId: ctx.registrationId ?? equipmentId,
    equipmentId,
    assetCode: null,
    serialNumber: null,
    equipmentName: null,
    modelId: null,
    modelCode: null,
    modelName: null,
    customerId: "",
    customerName: null,
    customerSiteId: null,
    customerSiteName: null,
    branchId: ctx.branchId,
    branchName: ctx.branchName,
    handoverPhase: ctx.handoverPhase ?? "EXPECTED",
    handoverCompleted: ctx.handoverCompleted,
    effectiveDate: ctx.commitment.effectiveDate,
    endDate: ctx.commitment.endDate,
    warrantyEndDate: ctx.commitment.warrantyEndDate,
    maintenanceStatus: ctx.commitment.maintenanceStatus,
    maintenanceCount: ctx.commitment.maintenanceCount,
    fixedDates: ctx.commitment.fixedDates ?? [],
    frequencyUnit: ctx.commitment.frequencyUnit,
    frequencyValue: ctx.commitment.frequencyValue,
    scope: ctx.commitment.scope,
    documentNo: ctx.commitment.documentNo,
    appendix: ctx.commitment.appendix,
    planningState: ctx.planningState,
    planCount: ctx.plans.length,
    plans: ctx.plans,
  };

  return (
    <div
      className="ws-card"
      style={{ marginTop: 12, padding: 12 }}
      aria-label="Cam kết và trạng thái lập lịch bảo trì"
    >
      {ctx.commitment.packageCode && <p>Gói {ctx.commitment.packageCode} · Phiên bản {ctx.commitment.packageRevision} · Giá đã chốt {Number(ctx.commitment.price).toLocaleString('vi-VN')} {ctx.commitment.currency}/thiết bị</p>}
      <div className="ws-toolbar">
        <div>
          <strong>Cam kết bảo trì (Workbook): </strong>
          <Badge status={ctx.planningState} />
        </div>
        {ctx.plans.length>0 && <MaintenanceAdjustmentButton equipmentId={equipmentId} onSaved={()=>{setRevision(v=>v+1);onCommitted?.();}} />}
        {canManage && ctx.planningState === "WAITING_PLANNING" && ctx.commitment.batchCode && <Link className="ws-button" to={`/app/maintenance?tab=planning&q=${encodeURIComponent(ctx.commitment.batchCode)}`}>Lập lịch theo lô/model</Link>}
        {canManage && ctx.planningState === "WAITING_PLANNING" && !ctx.commitment.batchCode && (
          <button
            type="button"
            className="ws-button ws-button--secondary"
            onClick={() => setOpenBuilder(true)}
          >
            Lập & chốt lịch bảo trì
          </button>
        )}
      </div>
      <div className="ws-stack" style={{ marginTop: 8 }}>
        {ctx.commitment.maintenanceStatus && (
          <p style={{ margin: 0 }}>
            Cam kết:{" "}
            {ctx.commitment.maintenanceStatus === "NO"
              ? "Không có gói bảo trì"
              : ctx.commitment.maintenanceStatus === "UNKNOWN"
                ? "Thiếu dữ liệu cam kết (cần đối chiếu)"
                : ctx.commitment.fixedDates.length > 0
                  ? `Ngày cố định (${ctx.commitment.fixedDates.join(", ")})`
                  : ctx.commitment.maintenanceCount
                    ? `${ctx.commitment.maintenanceCount} lần`
                    : "Có gói bảo trì"}
            {ctx.branchName ? ` · Chi nhánh phụ trách: ${ctx.branchName}` : ""}
          </p>
        )}
        {ctx.commitment.scope && (
          <p style={{ margin: 0 }}>Phạm vi: {maintenanceLabel(ctx.commitment.scope)}</p>
        )}
      </div>
      {openBuilder && (
        <MaintenancePlanBuilderModal
          targets={[builderItem]}
          onClose={() => setOpenBuilder(false)}
          onCommitted={() => {
            setOpenBuilder(false);
            setRevision((v) => v + 1);
            onCommitted?.();
          }}
        />
      )}
    </div>
  );
}

function BatchPlanningGroups({ groups, canManage, open }: {
  groups: NonNullable<PlanningQueueResponse['groups']>;
  canManage: boolean;
  open: (items: PlanningQueueItem[]) => void;
}) {
  return <div className="ws-table-wrap"><table className="ws-table">
    <thead><tr><th>LÔ / MODEL</th><th>THIẾT BỊ</th><th>CAM KẾT / THIẾT BỊ</th><th>THAO TÁC</th></tr></thead>
    <tbody>{groups.map(group => {
      const first = group.items[0];
      const waiting = group.items.filter(item => item.planningState === 'WAITING_PLANNING');
      return <tr key={group.key}>
        <td><strong>{group.batchCode ?? 'Hồ sơ cũ — chưa có mã lô'}</strong><small>{group.modelName ?? first?.modelId ?? 'Chưa rõ model'}</small><small>{first?.customerName ?? group.customerId} · {first?.customerSiteName ?? ''}</small><small>{first?.documentNo ?? ''}</small></td>
        <td>{group.count} thiết bị · {waiting.length} chờ lập lịch
          <details><summary>Xem serial</summary>{group.items.map(item => <div key={item.equipmentId}><Link className="ws-text-link" to={`/app/equipment/${item.equipmentId}`}>{item.assetCode} · {item.serialNumber}</Link> <Badge status={item.planningState} /></div>)}</details>
        </td>
        <td>{first?.maintenanceCount ? `${first.maintenanceCount} lần / thiết bị` : 'Chưa xác định số lần'}
          {first?.fixedDates.length ? <small>Ngày cố định: {first.fixedDates.join(', ')}</small> : first?.frequencyValue ? <small>Chu kỳ: {first.frequencyValue} {first.frequencyUnit}</small> : <small>Cần bổ sung chu kỳ hoặc ngày thực hiện</small>}
          {first?.scope && <small>{maintenanceLabel(first.scope)}</small>}
        </td>
        <td>{canManage && waiting.length > 0 ? <button className="ws-button" type="button" onClick={() => open(waiting)}>Lập lịch cả nhóm ({waiting.length} máy)</button> : 'Đã lập lịch hoặc cần đối chiếu cam kết'}</td>
      </tr>;
    })}</tbody>
  </table></div>;
}
