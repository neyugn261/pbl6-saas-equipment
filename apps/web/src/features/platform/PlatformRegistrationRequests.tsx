import { StatusBadge } from "../../components/Badges";
import { PlatformFilters } from "./PlatformFilters";
import { useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../../api/client";
import {
  AdminDialog,
  Screen,
  Field,
  State,
  Pager,
  Feedback,
} from "../../routes/administration-ui";
import { useDirectory } from "../../routes/registration-data";
import { useMutation } from "../../routes/administration-form";
import { ServiceCard, ServiceFacts } from "../workspace/ServiceDetailUI";
import CommercialFields from "./CommercialFields";
import PlatformPicker from "./PlatformPicker";
import { vnDate } from "./platform-data";
import type { Page } from "../../types/domain";
import "./platform.css";

const requestStates: Record<string, string> = {
  PENDING: "Chờ tiếp nhận",
  PROCESSING: "Đang xác minh",
  APPROVED: "Đã phê duyệt",
  REJECTED: "Đã từ chối",
};
type Applicant = Record<string, string | number | undefined>;
type RequestRecord = {
  id: string;
  reference: string;
  legalName: string;
  taxCode: string;
  contactName: string;
  contactEmail: string;
  interestedPlanName: string | null;
  createdAt: string;
  consentAt: string;
  consentVersion: string;
  status: string;
  version: number;
  original: Applicant;
  verified: Applicant | null;
  notes: string | null;
  reason: string | null;
  tenantId: string | null;
  contractId: string | null;
  invitationState: string;
  invitationUserId: string | null;
};
const base = "/platform/subscription-requests";
export function RegistrationRequestsPage() {
  const [params, setParams] = useSearchParams(),
    [rev, refresh] = useState(0),
    page = Math.max(1, Number(params.get("page")) || 1);
  const q = new URLSearchParams({
    ...Object.fromEntries(params),
    page: String(page),
    pageSize: "20",
  });
  const from = params.get("from") ?? "",
    to = params.get("to") ?? "",
    invalid = !!(from && to && from > to);
  if (/^\d{4}-\d{2}-\d{2}$/.test(from))
    q.set("from", new Date(`${from}T00:00:00+07:00`).toISOString());
  if (/^\d{4}-\d{2}-\d{2}$/.test(to))
    q.set("to", new Date(`${to}T23:59:59.999+07:00`).toISOString());
  const data = useDirectory<
    Page<RequestRecord> & { summary: Record<string, number> }
  >("organization", invalid ? null : `${base}?${q}`, rev);
  function filter(k: string, v: string) {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next);
  }
  return (
    <Screen
      title="Yêu cầu đăng ký"
      actions={
        <button
          className="ws-button ws-button--secondary"
          onClick={() => refresh((r) => r + 1)}
        >
          Làm mới
        </button>
      }
    >
      {data.value?.summary && (
        <div className="platform-summary">
          {Object.entries(requestStates).map(([k, label]) => (
            <Link key={k} to={`/admin/registration-requests?status=${k}`}>
              {label}
              <strong>{data.value!.summary[k] ?? "—"}</strong>
            </Link>
          ))}
        </div>
      )}
      <ServiceCard flushBody title="Hồ sơ doanh nghiệp gửi đến">
        <PlatformFilters
          reset={() => setParams({})}
          count={[from, to].filter(Boolean).length}
          advanced={
            <>
              <label>
                Gửi từ ngày · giờ VN
                <input
                  type="date"
                  value={from}
                  onChange={(e) => filter("from", e.target.value)}
                />
              </label>
              <label>
                Đến hết ngày
                <input
                  type="date"
                  value={to}
                  onChange={(e) => filter("to", e.target.value)}
                />
              </label>
            </>
          }
        >
          <label>
            Tìm tên / MST / liên hệ / email
            <input
              type="search"
              value={params.get("q") ?? ""}
              onChange={(e) => filter("q", e.target.value)}
              maxLength={100}
            />
          </label>
          <label>
            Trạng thái
            <select
              value={params.get("status") ?? ""}
              onChange={(e) => filter("status", e.target.value)}
            >
              <option value="">Tất cả</option>
              {Object.entries(requestStates).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <PlatformPicker
            label="Gói quan tâm"
            path="/platform/plans"
            selected={params.get("planId") ?? ""}
            onChange={(v) => filter("planId", v)}
          />
        </PlatformFilters>
        {invalid && (
          <p role="alert">Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.</p>
        )}
        <State {...data} />
        {data.value && (
          <>
            {data.value.items.length ? (
              <div className="ws-table-wrap">
                <table className="ws-table platform-actions-table">
                  <thead>
                    <tr>
                      <th>Mã yêu cầu</th>
                      <th>Doanh nghiệp</th>
                      <th>Người liên hệ</th>
                      <th>Gói quan tâm</th>
                      <th>Ngày gửi</th>
                      <th>Trạng thái</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.value.items.map((r) => (
                      <tr key={r.id}>
                        <td>{r.reference}</td>
                        <td>
                          {r.legalName}
                          <small>MST {r.taxCode}</small>
                        </td>
                        <td>
                          {r.contactName}
                          <small>{r.contactEmail}</small>
                        </td>
                        <td>{r.interestedPlanName ?? "Cần tư vấn"}</td>
                        <td>{vnDate(r.createdAt)}</td>
                        <td>
                          <StatusBadge
                            status={r.status}
                            label={requestStates[r.status]}
                          />
                        </td>
                        <td>
                          <Link
                            className="ws-button ws-button--secondary"
                            to={`/admin/registration-requests/${r.id}`}
                          >
                            Xem chi tiết
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="platform-empty">
                <strong>Chưa có yêu cầu phù hợp</strong>Hồ sơ sẽ xuất hiện tại
                đây khi doanh nghiệp gửi form đăng ký.
              </div>
            )}
            <Pager
              page={page}
              total={data.value.total}
              change={(p) => {
                const next = new URLSearchParams(params);
                next.set("page", String(p));
                setParams(next);
              }}
            />
          </>
        )}
      </ServiceCard>
    </Screen>
  );
}
const editable = [
  ["legalName", "Tên pháp lý"],
  ["displayName", "Tên hiển thị"],
  ["taxCode", "Mã số thuế"],
  ["address", "Địa chỉ"],
  ["industry", "Lĩnh vực"],
  ["companyEmail", "Email doanh nghiệp"],
  ["companyPhone", "Điện thoại doanh nghiệp"],
  ["contactName", "Người liên hệ"],
  ["contactPosition", "Chức vụ"],
  ["email", "Email liên hệ"],
  ["phone", "Điện thoại liên hệ"],
  ["adminName", "Quản trị viên dự kiến"],
  ["adminEmail", "Email quản trị viên"],
] as const;
const requiredFields = new Set([
  "legalName",
  "taxCode",
  "address",
  "contactName",
  "email",
  "phone",
  "adminName",
  "adminEmail",
]);
const applicantKeys = [
  "legalName",
  "displayName",
  "taxCode",
  "address",
  "industry",
  "companyEmail",
  "companyPhone",
  "contactName",
  "contactPosition",
  "email",
  "phone",
  "adminName",
  "adminEmail",
  "interestedPlanId",
  "estimatedEquipment",
  "estimatedUsers",
  "estimatedBranches",
  "needs",
  "plannedStart",
];
export function RegistrationRequestDetail() {
  const { id } = useParams(),
    [rev, refresh] = useState(0),
    data = useDirectory<RequestRecord>(
      "organization",
      id ? `${base}/${id}` : null,
      rev,
    );
  return (
    <Screen
      title={
        data.value
          ? `${data.value.reference} · ${data.value.legalName}`
          : "Hồ sơ đăng ký"
      }
      back={{ to: "/admin/registration-requests", label: "Về yêu cầu đăng ký" }}
      actions={
        <button
          className="ws-button ws-button--secondary"
          onClick={() => refresh((r) => r + 1)}
        >
          Làm mới
        </button>
      }
    >
      <State {...data} />
      {data.value && (
        <RequestEditor
          key={`${data.value.id}:${data.value.version}:${data.value.invitationState}`}
          row={data.value}
          reload={() => refresh((r) => r + 1)}
        />
      )}
    </Screen>
  );
}
function RequestEditor({
  row: initialRow,
  reload,
}: {
  row: RequestRecord;
  reload: () => void;
}) {
  const [row, setRow] = useState(initialRow),
    [draft, setDraft] = useState<Applicant>(() =>
      Object.fromEntries(
        applicantKeys
          .filter(
            (k) =>
              (initialRow.verified ?? initialRow.original)[k] !== undefined,
          )
          .map((k) => [k, (initialRow.verified ?? initialRow.original)[k]]),
      ),
    ),
    [notes, setNotes] = useState(initialRow.notes ?? ""),
    [rejecting, reject] = useState(false),
    [reason, setReason] = useState(""),
    [uncertain, setUncertain] = useState(false),
    [notice, setNotice] = useState(""),
    [editingVerification, editVerification] = useState(false),
    [verifying, setVerifying] = useState(false),
    action = useMutation(),
    pending = useRef<object | null>(null);
  const terminal = ["APPROVED", "REJECTED"].includes(row.status),
    locked = action.busy || uncertain,
    hasVerification = row.status === "PROCESSING" && !!row.verified;
  const verified = Object.fromEntries(
    Object.entries(draft).filter(
      ([key, value]) => requiredFields.has(key) || value !== "",
    ),
  );
  function closeRejection() {
    reject(false);
    setReason("");
  }
  async function submitRejection() {
    await action.run(async () => {
      const updated = await api.organization<RequestRecord>(
        `${base}/${row.id}/reject`,
        {
          method: "POST",
          body: { version: row.version, reason: reason.trim() },
        },
      );
      setRow(updated);
      setNotice("Từ chối yêu cầu thành công");
      closeRejection();
    });
  }
  function restoreVerification() {
    setDraft(
      Object.fromEntries(
        applicantKeys
          .filter((key) => (row.verified ?? row.original)[key] !== undefined)
          .map((key) => [key, (row.verified ?? row.original)[key]]),
      ),
    );
    setNotes(row.notes ?? "");
    editVerification(false);
  }
  async function saveVerification() {
    setNotice("");
    setVerifying(true);
    await action
      .run(async () => {
        const updated = await api.organization<RequestRecord>(
          `${base}/${row.id}`,
          {
            method: "PATCH",
            body: { version: row.version, verified, notes },
          },
        );
        setRow(updated);
        setDraft(updated.verified ?? draft);
        setNotes(updated.notes ?? "");
        editVerification(false);
        setNotice(
          hasVerification
            ? "Lưu thay đổi xác minh thành công"
            : "Tiếp nhận yêu cầu thành công",
        );
      })
      .finally(() => setVerifying(false));
  }
  async function approve(body: object) {
    pending.current = body;
    try {
      await api.organization(`${base}/${row.id}/approve`, {
        method: "POST",
        body,
      });
      pending.current = null;
      reload();
    } catch (e) {
      if (!(e instanceof ApiError) || e.status >= 500) setUncertain(true);
      else pending.current = null;
      throw e;
    }
  }
  return (
    <>
      <div className="platform-process" aria-label="Tiến trình đăng ký">
        {[
          "Tiếp nhận",
          "Xác minh / thỏa thuận",
          "Phê duyệt",
          "Lời mời kích hoạt",
        ].map((s, i) => (
          <span
            key={s}
            data-active={
              row.status === "REJECTED"
                ? false
                : i <=
                  (row.status === "APPROVED"
                    ? row.invitationState === "QUEUED"
                      ? 3
                      : 2
                    : row.status === "PROCESSING"
                      ? 1
                      : 0)
            }
          >
            {i + 1}. {s}
          </span>
        ))}
        <StatusBadge status={row.status} label={requestStates[row.status]} />
      </div>
      <div className="platform-request-grid">
        <div>
          <ServiceCard title="Hồ sơ đăng ký gốc">
            <ServiceFacts
              items={editable.map(([key, label]) => ({
                label,
                value: String(row.original[key] ?? "Chưa cung cấp"),
              }))}
            />
          </ServiceCard>
          <ServiceCard title="Nhu cầu sử dụng">
            <ServiceFacts
              items={[
                "estimatedEquipment",
                "estimatedUsers",
                "estimatedBranches",
                "plannedStart",
                "needs",
              ].map((key, i) => ({
                label: [
                  "Thiết bị dự kiến",
                  "Tài khoản dự kiến",
                  "Chi nhánh dự kiến",
                  "Dự kiến triển khai",
                  "Ghi chú nhu cầu",
                ][i],
                value: String(row.original[key] ?? "Chưa cung cấp"),
              }))}
            />
          </ServiceCard>
        </div>
        <div>
          {row.verified && (
            <ServiceCard title="Thông tin đã xác minh">
              <ServiceFacts
                items={editable.map(([key, label]) => ({
                  label,
                  value: String(row.verified?.[key] ?? "Chưa cung cấp"),
                }))}
              />
              {row.notes && (
                <p className="platform-verification-notes">
                  <strong>Ghi chú xác minh:</strong> {row.notes}
                </p>
              )}
            </ServiceCard>
          )}
          <ServiceCard title="Trạng thái xử lý">
            <ServiceFacts
              items={[
                { label: "Ngày gửi", value: vnDate(row.createdAt) },
                {
                  label: "Gói quan tâm",
                  value: row.interestedPlanName ?? "Cần tư vấn",
                },
                { label: "Trạng thái", value: requestStates[row.status] },
                {
                  label: "Đồng ý xử lý dữ liệu",
                  value: `${vnDate(row.consentAt)} · ${row.consentVersion}`,
                },
              ]}
            />
            {row.reason && <p>Lý do đóng: {row.reason}</p>}
            {!rejecting && <Feedback action={action} />}

            {row.status === "APPROVED" && (
              <>
                <p>Đã tạo doanh nghiệp và hợp đồng.</p>
                <div className="ws-actions">
                  <Link
                    className="ws-button ws-button--secondary"
                    to={`/admin/tenants/${row.tenantId}`}
                  >
                    Hồ sơ doanh nghiệp
                  </Link>
                  <Link
                    className="ws-button ws-button--secondary"
                    to={`/admin/tenants/${row.tenantId}/contracts/${row.contractId}`}
                  >
                    Hợp đồng
                  </Link>
                </div>
                <p>
                  {row.invitationState === "QUEUED"
                    ? "Đã tiếp nhận lời mời. Xem kết quả trong mục Quản trị viên."
                    : row.invitationState === "ERROR"
                      ? "Đã phê duyệt — chưa gửi được lời mời. Thử lại để đối soát, không tạo tenant/hợp đồng mới."
                      : "Chưa hoàn tất cấp lời mời."}
                </p>
                <Link
                  className="ws-text-link"
                  to={`/admin/tenants/${row.tenantId}#section=admins`}
                >
                  Xem tài khoản và trạng thái thư →
                </Link>
                {row.invitationState !== "QUEUED" && (
                  <button
                    className="ws-button"
                    disabled={action.busy}
                    onClick={() =>
                      void action.run(async () => {
                        await api.organization(`${base}/${row.id}/invitation`, {
                          method: "POST",
                        });
                        reload();
                      })
                    }
                  >
                    {action.busy
                      ? "Đang đối soát…"
                      : "Thử lại / đối soát lời mời"}
                  </button>
                )}
              </>
            )}
          </ServiceCard>
        </div>
      </div>
      {!terminal && (
        <ServiceCard title="Xác minh và thỏa thuận">
          <form
            className="live-form admin-form"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const contract = Object.fromEntries(
                [
                  "number",
                  "platformRepresentative",
                  "vendorRepresentative",
                  "signedOn",
                  "startsOn",
                  "endsOn",
                  "plan",
                  "planId",
                  "scope",
                  "limits",
                  "support",
                ]
                  .filter((k) => form.get(k))
                  .map((k) => [k, form.get(k)]),
              ) as Record<string, unknown>;
              for (const key of ["monthlyPrice", "months", "discountBps"])
                contract[key] = Number(form.get(key));
              contract.primary = form.get("primary") === "true";
              if (
                !window.confirm(
                  `Phê duyệt ${row.reference}: tạo doanh nghiệp ${form.get("tenantCode")}, hợp đồng ${form.get("number")} và cấp lời mời cho ${draft.adminEmail}?`,
                )
              )
                return;
              void action.run(async () => {
                const body: Record<string, unknown> = {
                  version: row.version,
                  verified,
                  notes,
                  tenantCode: form.get("tenantCode"),
                  informationVerified: form.get("informationVerified") === "on",
                  agreementConfirmed: form.get("agreementConfirmed") === "on",
                  planVersion: Number(form.get("planVersion")),
                  contract,
                };
                const file = form.get("file");
                if (file instanceof File && file.size) {
                  if (file.size > 2 * 1024 * 1024)
                    throw new Error("PDF tối đa 2 MiB");
                  const bytes = new Uint8Array(await file.arrayBuffer());
                  let binary = "";
                  for (let offset = 0; offset < bytes.length; offset += 8192)
                    binary += String.fromCharCode(
                      ...bytes.subarray(offset, offset + 8192),
                    );
                  body.attachmentBase64 = btoa(binary);
                  body.attachmentName = file.name;
                }
                await approve(body);
              });
            }}
          >
            <fieldset disabled={locked}>
              {hasVerification && !editingVerification && (
                <div className="platform-verification-saved">
                  <span
                    className="platform-verification-check"
                    aria-hidden="true"
                  >
                    ✓
                  </span>
                  <strong>Đã lưu thông tin xác minh</strong>
                </div>
              )}
              {(!hasVerification || editingVerification) && (
                <div className="platform-verification-fields">
                  <div className="ws-form-grid">
                    {editable.map(([key, label]) => (
                      <Field
                        key={key}
                        name={`verified-${key}`}
                        label={label}
                        value={String(draft[key] ?? "")}
                        onChange={(value) =>
                          setDraft((d) => ({ ...d, [key]: value }))
                        }
                        required={requiredFields.has(key)}
                        type={
                          key.toLowerCase().includes("email") ? "email" : "text"
                        }
                        max={key === "address" ? 500 : 200}
                      />
                    ))}
                  </div>
                  <label>
                    Ghi chú xác minh
                    <textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      maxLength={2000}
                    />
                  </label>
                </div>
              )}
              <div className="ws-actions">
                {(!hasVerification || editingVerification) && (
                  <button
                    className="ws-button ws-button--secondary"
                    type="button"
                    onClick={() => void saveVerification()}
                  >
                    {verifying
                      ? "Đang lưu xác minh…"
                      : hasVerification
                        ? "Lưu thay đổi xác minh"
                        : "Tiếp nhận / lưu xác minh"}
                  </button>
                )}
                {hasVerification && !editingVerification && (
                  <button
                    className="ws-button ws-button--secondary"
                    type="button"
                    onClick={() => editVerification(true)}
                  >
                    Chỉnh sửa bản xác minh
                  </button>
                )}
                {hasVerification && editingVerification && (
                  <button
                    className="ws-button ws-button--secondary"
                    type="button"
                    onClick={restoreVerification}
                  >
                    Hủy chỉnh sửa
                  </button>
                )}
                <button
                  className="ws-button ws-button--secondary"
                  type="button"
                  onClick={() => {
                    setNotice("");
                    setReason("");
                    reject(true);
                  }}
                >
                  Từ chối yêu cầu
                </button>
              </div>

              <hr />
              <div className="ws-form-grid">
                <Field
                  name="tenantCode"
                  label="Mã đăng nhập doanh nghiệp"
                  required
                  pattern="[A-Z0-9][A-Z0-9-]{1,49}"
                />
                <Field name="number" label="Số hợp đồng" required />
                <Field
                  name="platformRepresentative"
                  label="Đại diện Servio"
                  required
                />
                <Field
                  name="vendorRepresentative"
                  label="Đại diện ký phía doanh nghiệp"
                  required
                />
                <Field name="signedOn" label="Ngày ký" type="date" required />
                <Field
                  name="scope"
                  label="Phạm vi dịch vụ"
                  required
                  max={2000}
                />
                <CommercialFields includeVersion />
                <Field name="support" label="Mức hỗ trợ" max={1000} />
                <label>
                  Hợp đồng PDF (tùy chọn, tối đa 2 MiB)
                  <input
                    type="file"
                    name="file"
                    accept="application/pdf,.pdf"
                  />
                </label>
              </div>
              <div
                className="platform-confirmations"
                role="group"
                aria-label="Xác nhận trước khi phê duyệt"
              >
                <label className="platform-confirmation">
                  <input type="checkbox" name="informationVerified" required />
                  <span>
                    Đã xác minh thông tin doanh nghiệp và quản trị viên dự kiến.
                  </span>
                </label>
                <label className="platform-confirmation">
                  <input type="checkbox" name="agreementConfirmed" required />
                  <span>
                    Hai bên đã thống nhất và ký hợp đồng bên ngoài; điều khoản
                    ghi nhận đúng thỏa thuận.
                  </span>
                </label>
              </div>
              {editingVerification && (
                <p className="admin-dialog-context">
                  Lưu hoặc hủy chỉnh sửa bản xác minh trước khi phê duyệt.
                </p>
              )}
              <button
                className="ws-button"
                type="submit"
                disabled={editingVerification}
              >
                {action.busy && !verifying && !rejecting && !uncertain
                  ? "Đang phê duyệt…"
                  : "Phê duyệt và cấp quyền"}
              </button>
            </fieldset>
            {uncertain && (
              <div role="alert">
                <p>
                  Chưa xác nhận được kết quả. Thử lại cùng dữ liệu để đối soát;
                  không tạo lại hồ sơ.
                </p>
                <button
                  type="button"
                  className="ws-button"
                  disabled={action.busy}
                  onClick={() =>
                    void action.run(() => approve(pending.current!))
                  }
                >
                  {action.busy ? "Đang đối soát…" : "Đối soát phê duyệt"}
                </button>
              </div>
            )}
          </form>
        </ServiceCard>
      )}
      {notice && (
        <AdminDialog
          title={notice}
          close={() => setNotice("")}
          className="platform-request-success-dialog"
        >
          <div className="platform-request-success">
            <span className="platform-request-success-icon" aria-hidden="true">
              ✓
            </span>
            <p>
              Hồ sơ <strong>{row.reference}</strong> ·{" "}
              <strong>{row.legalName}</strong>
            </p>
            <StatusBadge
              status={row.status}
              label={requestStates[row.status]}
            />
            <p>
              {row.status === "REJECTED"
                ? "Đã lưu lý do từ chối và đóng hồ sơ."
                : "Đã lưu xác minh. Hồ sơ chưa được phê duyệt."}
            </p>
            {row.status === "REJECTED" && row.reason && (
              <blockquote>{row.reason}</blockquote>
            )}
            <button
              type="button"
              className="ws-button"
              onClick={() => setNotice("")}
            >
              Đã hiểu
            </button>
          </div>
        </AdminDialog>
      )}
      {rejecting && (
        <AdminDialog
          title="Từ chối yêu cầu đăng ký"
          close={closeRejection}
          busy={action.busy}
          className="platform-rejection-dialog"
        >
          <div className="platform-rejection">
            <p className="admin-dialog-context">
              Nhập lý do từ chối hồ sơ <strong>{row.reference}</strong> của{" "}
              <strong>{row.legalName}</strong>. Lý do sẽ được lưu vào hồ sơ.
            </p>
            <label className="platform-rejection-field">
              <span>
                Lý do từ chối <span className="admin-required">*</span>
              </span>
              <textarea
                autoFocus
                rows={5}
                maxLength={1000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                aria-label="Lý do từ chối"
              />
              <small>Tối đa 1.000 ký tự.</small>
            </label>
            <Feedback action={action} />
            <div className="ws-actions admin-form-actions">
              <button
                type="button"
                className="ws-button ws-button--secondary"
                disabled={action.busy}
                onClick={closeRejection}
              >
                Hủy
              </button>
              <button
                type="button"
                className="ws-button platform-danger"
                disabled={!reason.trim() || action.busy}
                onClick={() => void submitRejection()}
              >
                {action.busy ? "Đang từ chối…" : "Xác nhận từ chối"}
              </button>
            </div>
          </div>
        </AdminDialog>
      )}
    </>
  );
}
