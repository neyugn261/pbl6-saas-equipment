import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useSession } from "../auth/session";
import { useDirectory, errorText } from "./registration-data";
import { DirectoryPicker } from "./registration-shared";
import { downloadBlob } from "../features/equipment/spreadsheet";
type RecordView = {
  id: string;
  version: number;
  status: string;
  importedCommitment?: unknown;
  sellerWorkflow?: { phase: string; frozen: unknown } | null;
  handoverId?: string | null;
  warranty?: unknown;
  maintenance?: unknown;
};
const labels: Record<string, string> = {
  EXPECTED: "Dự kiến giao",
  WAITING_RECIPIENT: "Chờ người nhận đủ quyền",
  WAITING_HANDOVER: "Chờ Customer Admin xác nhận",
  COMPLETED: "Đã hoàn tất",
};
export function SellerIntakePanel({
  record,
  actualDate,
  equipment,
  onSaved,
}: {
  record: RecordView;
  actualDate?: string | null;
  equipment?: {
    assetCode: string;
    serialNumber: string;
    displayName?: string | null;
  };
  onSaved: () => void;
}) {
  const [reason, setReason] = useState(""),
    [sellerName, setSellerName] = useState(""),
    [signed, setSigned] = useState(false),
    [planned, setPlanned] = useState("");
  const [editing, setEditing] = useState(false),
    [termsText, setTermsText] = useState(""),
    [warrantyText, setWarrantyText] = useState(""),
    [maintenanceText, setMaintenanceText] = useState(""),
    [actual, setActual] = useState(actualDate ?? "");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  if (!record.importedCommitment) return null;
  const terms = record.importedCommitment as {
    warranty: { status: string };
    maintenance: { status: string; snapshot?: Record<string, string> };
    documentNo?: string;
    documentDate?: string;
  };
  const warranty = record.warranty as
    { startDate?: string; endDate?: string } | undefined;
  const statusName = (status: string) =>
    ({ YES: "Có", NO: "Không có", UNKNOWN: "Chưa rõ — cần đối chiếu" })[
      status
    ] ?? status;
  const act = async (action: string, body: object) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api.asset(`/seller-intake/${record.id}/${action}`, {
        method: "POST",
        body: { expectedVersion: record.version, ...body },
      });
      onSaved();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };
  const saveCorrection = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api.asset(`/equipment-registrations/${record.id}`, {
        method: "PATCH",
        body: {
          expectedVersion: record.version,
          serviceCommitmentReason: reason,
          serviceCommitment: JSON.parse(termsText),
          warranty: JSON.parse(warrantyText),
          maintenance: JSON.parse(maintenanceText),
          ...(actual ? { handoverDate: actual } : {}),
        },
      });
      setEditing(false);
      onSaved();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void act("submit", {
      reason,
      sellerName,
      signedDocument: signed,
      ...(planned ? { plannedDeliveryDate: planned } : {}),
    });
  };
  return (
    <section className="m1-card">
      <h2>Tiếp nhận theo chứng từ bên bán</h2>
      {equipment && (
        <p>
          <strong>
            {equipment.assetCode} · serial {equipment.serialNumber}
          </strong>
          {equipment.displayName ? ` · ${equipment.displayName}` : ""}
        </p>
      )}
      <p>
        Chứng từ: {terms.documentNo || "Chưa ghi số"} ·{" "}
        {terms.documentDate || "Chưa ghi ngày"}
      </p>
      <p>
        Bảo hành: {statusName(terms.warranty.status)}
        {warranty?.startDate
          ? ` · ${warranty.startDate} → ${warranty.endDate}`
          : ""}
      </p>
      <p>
        Bảo trì: {statusName(terms.maintenance.status)}
        {terms.maintenance.snapshot?.maintenanceCount
          ? ` · ${terms.maintenance.snapshot.maintenanceCount} lần cam kết`
          : ""}
      </p>
      {terms.maintenance.snapshot?.fixedDates && (
        <p>Lịch cố định: {terms.maintenance.snapshot.fixedDates}</p>
      )}
      <p>
        {record.sellerWorkflow
          ? (labels[record.sellerWorkflow.phase] ?? record.sellerWorkflow.phase)
          : "Đã tiếp nhận dữ liệu; cần đối chiếu căn cứ bàn giao"}
      </p>
      <p>
        Quyền lợi theo từng serial. Chưa rõ bảo trì không chặn bảo hành đã xác
        minh; lịch có số lần/ngày cố định chờ Maintenance lập kế hoạch.
      </p>
      <details>
        <summary>Snapshot điều khoản và căn cứ gốc</summary>
        <pre style={{ whiteSpace: "pre-wrap" }}>
          {JSON.stringify(
            record.sellerWorkflow?.frozen ?? record.importedCommitment,
            null,
            2,
          )}
        </pre>
      </details>
      {error && (
        <p role="alert">
          {error} Hãy đọc lại hồ sơ trước khi thử lại nếu mất phản hồi.
        </p>
      )}
      {record.status === "DRAFT" && !record.sellerWorkflow && (
        <>
          <button
            disabled={busy}
            onClick={() => {
              setTermsText(JSON.stringify(record.importedCommitment, null, 2));
              setWarrantyText(
                JSON.stringify(
                  record.warranty ?? { mode: "UNCONFIRMED" },
                  null,
                  2,
                ),
              );
              setMaintenanceText(
                JSON.stringify(
                  record.maintenance ?? { mode: "UNCONFIRMED" },
                  null,
                  2,
                ),
              );
              setActual(actualDate ?? "");
              setEditing((value) => !value);
            }}
          >
            Đối chiếu / sửa điều khoản tiếp nhận
          </button>
          {editing && (
            <form onSubmit={(event) => void saveCorrection(event)}>
              <p>
                Giữ đúng khóa của workbook; YES = có, NO = không có, UNKNOWN =
                chưa rõ. Việc sửa lưu người thực hiện, phiên bản và lý do; không
                tự lập lịch bảo trì.
              </p>
              <label>
                Điều khoản và chứng từ (JSON)
                <textarea
                  required
                  rows={16}
                  value={termsText}
                  onChange={(e) => setTermsText(e.target.value)}
                />
              </label>
              <label>
                Lựa chọn bảo hành (JSON)
                <textarea
                  required
                  rows={8}
                  value={warrantyText}
                  onChange={(e) => setWarrantyText(e.target.value)}
                />
              </label>
              <label>
                Lựa chọn bảo trì (JSON)
                <textarea
                  required
                  rows={5}
                  value={maintenanceText}
                  onChange={(e) => setMaintenanceText(e.target.value)}
                />
              </label>
              <label>
                Ngày bàn giao thực tế
                <input
                  type="date"
                  value={actual}
                  onChange={(e) => setActual(e.target.value)}
                />
              </label>
              <label>
                Lý do sửa
                <textarea
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <button disabled={busy || !reason.trim()}>
                Lưu bản đối chiếu có lịch sử
              </button>
            </form>
          )}
        </>
      )}
      {record.status === "DRAFT" && !record.sellerWorkflow && !editing && (
        <form onSubmit={submit}>
          <label>
            Bên giao / doanh nghiệp cung cấp
            <input
              required
              maxLength={200}
              value={sellerName}
              onChange={(e) => setSellerName(e.target.value)}
            />
          </label>
          <label>
            Lý do và căn cứ đối chiếu
            <textarea
              required
              maxLength={2000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <label>
            Ngày dự kiến giao (chỉ khi chưa có ngày thực tế)
            <input
              type="date"
              value={planned}
              onChange={(e) => setPlanned(e.target.value)}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={signed}
              onChange={(e) => setSigned(e.target.checked)}
            />
            Tôi đã đối chiếu biên bản ký sẵn có số, ngày và căn cứ trong
            workbook
          </label>
          <button disabled={busy || !reason.trim() || !sellerName.trim()}>
            Xác nhận căn cứ theo chứng từ
          </button>
        </form>
      )}
      {record.status === "DRAFT" && record.sellerWorkflow && (
        <>
          {record.sellerWorkflow.phase === "WAITING_RECIPIENT" && (
            <button disabled={busy} onClick={() => void act("dispatch", {})}>
              Kiểm tra người nhận và gửi bàn giao
            </button>
          )}
          <label>
            Lý do mở lại để sửa
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button
            disabled={busy || !reason.trim()}
            onClick={() => void act("reopen", { reason })}
          >
            Mở lại hồ sơ có ghi lịch sử
          </button>
        </>
      )}
      {record.handoverId && (
        <Link to={`/app/equipment-handovers/${record.handoverId}`}>
          Xem snapshot bàn giao
        </Link>
      )}
    </section>
  );
}
const escapeHtml = (text: unknown) =>
  String(text ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
async function exportSellerReceipt(customerId: string, documentNo = "") {
  const query = new URLSearchParams({
    customerId,
    ...(documentNo ? { documentNo } : {}),
  });
  const response = await api.asset<{
    items: { id: string; status: string; snapshot: Record<string, unknown> }[];
    instructions: string;
  }>(`/seller-receipts?${query}`);
  if (!response.items.length)
    throw new Error("Chưa có snapshot đã gửi để xuất.");
  const sections = response.items.map((item) => {
    const s = item.snapshot;
    return `<section><h2>${escapeHtml(s.assetCode)} · ${escapeHtml(s.serialNumber)}</h2><p>Bên giao: ${escapeHtml(s.sellerName)} · Bên nhận: ${escapeHtml(s.customerName)}</p><p>Cơ sở: ${escapeHtml(s.siteName)} · ${escapeHtml(s.siteAddress)}</p><p>Ngày bàn giao: ${escapeHtml(s.handoverDate)} · Trạng thái: ${escapeHtml(item.status)}</p><h3>Bảo hành theo máy</h3><pre>${escapeHtml(JSON.stringify(s.warranty, null, 2))}</pre><h3>Bảo trì và lịch cố định đã cam kết</h3><pre>${escapeHtml(JSON.stringify(s.maintenance, null, 2))}</pre><h3>Điều khoản và nguồn chứng từ</h3><pre>${escapeHtml(JSON.stringify(s.terms, null, 2))}</pre></section>`;
  });
  downloadBlob(
    new Blob(
      [
        `<!doctype html><html lang="vi"><meta charset="utf-8"><title>Phiếu bàn giao</title><style>body{font:14px sans-serif;max-width:900px;margin:40px auto}pre{white-space:pre-wrap}section{break-inside:avoid;border-bottom:1px solid #ddd;padding:16px 0}</style><h1>Phiếu thiết bị và quyền lợi theo chứng từ</h1>${sections.join("")}<p>${escapeHtml(response.instructions)}</p></html>`,
      ],
      { type: "text/html;charset=utf-8" },
    ),
    `phieu-ban-giao-${customerId}-${documentNo || "tat-ca"}.html`,
  );
}
export function SellerAccountTasks() {
  const [revision, setRevision] = useState(0),
    [state, setState] = useState("WAITING_RECIPIENT"),
    [customerId, setCustomer] = useState(""),
    [documentNo, setDocument] = useState(""),
    [error, setError] = useState("");
  const queue = useDirectory<{
    total: number;
    accountTasks: {
      customerId: string;
      count: number;
      href: string;
      registrationIds: string[];
    }[];
    items: {
      id: string;
      version: number;
      status: string;
      equipment: {
        assetCode: string;
        serialNumber: string;
        customerId: string;
      };
    }[];
  }>("assetM2", `/seller-intake?state=${state}`, revision);
  return (
    <section className="m1-card">
      <h2>Đối chiếu hậu mãi theo chứng từ</h2>
      <label>
        Hàng chờ
        <select value={state} onChange={(e) => setState(e.target.value)}>
          <option value="WAITING_RECIPIENT">Khách cần người nhận</option>
          <option value="UNKNOWN_WARRANTY">Bảo hành chưa rõ</option>
          <option value="WAITING_PLANNING">Bảo trì chờ lập kế hoạch</option>
          <option value="ALL">Toàn bộ hồ sơ nhập</option>
        </select>
      </label>
      <button onClick={() => setRevision((v) => v + 1)}>
        Tải lại hàng chờ
      </button>
      {queue.loading && <p>Đang tải…</p>}
      {queue.error && <p role="alert">{queue.error}</p>}
      {queue.value && (
        <>
          <p>{queue.value.total} hồ sơ phù hợp</p>
          <ul>
            {queue.value.accountTasks.map((task) => (
              <li key={task.customerId}>
                <Link to={task.href}>
                  Chuẩn bị người nhận cho khách · {task.count} hồ sơ
                </Link>
                <p>
                  Tenant Admin dùng luồng tài khoản hiện hành, gắn membership
                  đúng khách rồi kiểm tra và gửi từng hồ sơ.
                </p>
                <Link to="/users/invite">Mở luồng N4 mời người dùng</Link>
                <SellerRecipientReadiness
                  customerId={task.customerId}
                  revision={revision}
                />
              </li>
            ))}
          </ul>
          <ul>
            {queue.value.items.map((row) => (
              <li key={row.id}>
                <Link to={`/app/equipment-registrations/${row.id}`}>
                  {row.equipment.assetCode} · {row.equipment.serialNumber}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Xuất phiếu riêng theo khách / biên bản</h3>
      <DirectoryPicker
        label="Khách nhận phiếu"
        area="organization"
        path="/customers"
        selected={customerId}
        onChange={setCustomer}
      />
      <label>
        Số chứng từ (tùy chọn)
        <input
          value={documentNo}
          onChange={(e) => setDocument(e.target.value)}
        />
      </label>
      <button
        disabled={!customerId}
        onClick={() => {
          setError("");
          void exportSellerReceipt(customerId, documentNo).catch((cause) =>
            setError(errorText(cause)),
          );
        }}
      >
        Xuất phiếu HTML để in / lưu PDF
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
export function SellerRecipientReadiness({
  customerId,
  revision,
}: {
  customerId: string;
  revision: number;
}) {
  const { profile } = useSession();
  const canLink =
    profile?.userType === "TENANT_STAFF" &&
    profile.roles.includes("TENANT_ADMIN");
  const [localRevision, setLocalRevision] = useState(0),
    [userId, setUserId] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const link = async () => {
    if (!canLink || !userId || !confirmed || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const user = await api.identity<{
        status: string;
        userType: string;
        roles: string[];
        customerId: string | null;
      }>(`/users/${userId}`);
      if (
        user.status !== "ACTIVE" ||
        user.userType !== "CUSTOMER" ||
        !user.roles.includes("CUSTOMER_ADMIN")
      )
        throw new Error("Chọn Customer Admin đã kích hoạt.");
      if (user.customerId && user.customerId !== customerId)
        throw new Error(
          "Tài khoản đang thuộc khách khác. Đối chiếu tại luồng quản lý tài khoản trước khi chuyển khách.",
        );
      await api.organization(`/customers/${customerId}/memberships`, {
        method: "POST",
        body: { userId },
      });
      setLocalRevision((v) => v + 1);
      setUserId("");
      setConfirmed(false);
      setMessage(
        "Đã gắn membership. Kiểm tra trạng thái người nhận rồi mở từng hồ sơ để gửi bàn giao.",
      );
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };
  const value = useDirectory<{ state: string; ready: boolean }>(
    "assetM2",
    `/seller-intake/customers/${customerId}/readiness`,
    revision + localRevision,
  );
  const labels: Record<string, string> = {
    MISSING_RECIPIENT: "Thiếu người nhận",
    INVITED_PENDING_ACTIVATION: "Đã mời / chờ kích hoạt",
    MISSING_MEMBERSHIP: "Tài khoản thiếu membership",
    READY: "Sẵn sàng nhận bàn giao",
    ADMIN_REVIEW_REQUIRED: "Tenant Admin cần kiểm tra tài khoản",
  };
  return (
    <div>
      <p>
        {value.error ||
          (value.value
            ? (labels[value.value.state] ?? value.value.state)
            : "Đang kiểm tra người nhận…")}
      </p>
      {canLink && value.value && !value.value.ready && (
        <>
          <DirectoryPicker
            label="Customer Admin đã kích hoạt"
            area="identity"
            path="/users?userType=CUSTOMER&role=CUSTOMER_ADMIN&status=ACTIVE"
            selected={userId}
            onChange={(id) => {
              setUserId(id);
              setConfirmed(false);
              setMessage("");
            }}
          />
          <p>
            Khách nhận membership: {customerId}. Chỉ gắn sau khi đối chiếu đúng
            người nhận của khách này.
          </p>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Tôi đã đối chiếu tài khoản với khách nhận bàn giao này
          </label>
          <button
            disabled={busy || !userId || !confirmed}
            onClick={() => void link()}
          >
            Gắn người nhận qua Organization
          </button>
        </>
      )}
      {error && (
        <p role="alert">
          {error} Nếu mất phản hồi, tải lại hàng chờ trước khi thử lại.
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
