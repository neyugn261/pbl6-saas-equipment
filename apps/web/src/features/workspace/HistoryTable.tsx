import { useState } from "react";
import { Link } from "react-router-dom";
import { maintenanceLabel } from "../equipment/maintenance-label";
import { Eye } from "lucide-react";
import { useSession } from "../../auth/session";
import { AdminDialog } from "../../routes/administration-ui";
import { BusinessChanges, BusinessValues } from "./ServiceDetailUI";
import { EquipmentIdentity, RelatedName } from "./WorkspaceUI";
import { roleNames } from "./role-workspace";
import "./history-table.css";

type Row = Record<string, unknown>;
const record = (value: unknown): Row =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Row)
    : {};
const text = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";
function time(value: unknown) {
  if (!value) return "—";
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime())
    ? "—"
    : parsed.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

export default function HistoryTable({
  items,
  eventLabel,
  label,
  showCustomer = false,
  visibleChangeFields,
  recordKind,
}: {
  items: Row[];
  eventLabel: (event: unknown) => string;
  label: string;
  showCustomer?: boolean;
  visibleChangeFields?: ReadonlySet<string>;
  recordKind?: "plan" | "task";
}) {
  const { profile } = useSession();
  const customer = profile?.userType === "CUSTOMER";
  const base = customer ? "/portal" : "/app";
  const [selectedKey, select] = useState<string | null>(null);
  const rowKey = (row: Row, index: number) => text(row.id) || String(index);
  const selected = items.find(
    (row, index) => rowKey(row, index) === selectedKey,
  );
  function equipment(row: Row) {
    const context = record(row.context);
    const id = text(row.equipmentId) || text(context.equipmentId);
    if (!id)
      return (
        <span className="history-table-muted">
          Không gắn một thiết bị cụ thể
        </span>
      );
    const code = text(context.assetCode) || text(row.assetCode);
    const serial = text(context.serialNumber) || text(row.serialNumber);
    const name = text(context.displayName) || text(row.equipmentName);
    const snapshot =
      code || serial || name
        ? {
            ...context,
            assetCode: code,
            serialNumber: serial,
            displayName: name,
          }
        : undefined;
    return (
      <div className="history-table-identity">
        <Link to={base + "/equipment/" + id}>
          <EquipmentIdentity equipmentId={id} equipment={snapshot} />
        </Link>
      </div>
    );
  }
  function ownership(row: Row) {
    const context = record(row.context);
    const customerId = text(row.customerId) || text(context.customerId);
    const siteId =
      text(row.customerSiteId) ||
      text(context.customerSiteId) ||
      text(context.siteId);
    return (
      <div className="history-table-identity">
        {customerId ? (
          <RelatedName
            area="organization"
            path={"/customers/" + customerId}
            initial={text(context.customerName) || text(row.customerName)}
            fallback="Chưa tải được tên khách hàng"
          />
        ) : (
          <span>—</span>
        )}
        {siteId && (
          <small>
            <RelatedName
              area="organization"
              path={"/sites/" + siteId}
              initial={
                text(context.customerSiteName) ||
                text(context.siteName) ||
                text(row.customerSiteName)
              }
              fallback="Chưa tải được tên cơ sở"
            />
          </small>
        )}
      </div>
    );
  }
  function actor(row: Row) {
    if (row.actorType === "SYSTEM") return <span>Hệ thống</span>;
    const actorId =
      text(row.actorId) || text(row.createdBy) || text(row.changedBy);
    const own = actorId && actorId.toLowerCase() === profile?.id?.toLowerCase();
    const name =
      text(row.actorName) ||
      text(row.createdByName) ||
      text(row.changedByName) ||
      (own ? profile?.fullName : "");
    const roles = Array.isArray(row.actorRoles)
      ? row.actorRoles.map(
          (role) =>
            roleNames[String(role) as keyof typeof roleNames] || "Nhân viên",
        )
      : [];
    return (
      <div className="history-table-identity">
        <span>{name || "Chưa có tên hiển thị"}</span>
        {roles.length > 0 && <small>{[...new Set(roles)].join(", ")}</small>}
      </div>
    );
  }
  function notes(row: Row) {
    const context = record(row.context),
      changes = record(row.changes),
      metadata = record(row.metadata);
    const candidates = customer
      ? [row.customerNote, row.reason, context.reason, metadata.customerSummary]
      : [
          row.reason,
          row.reasonInternal,
          context.reason,
          changes.reason,
          row.description,
          row.customerNote,
          metadata.customerSummary,
        ];
    return [...new Set(candidates.map(text).filter(Boolean))].join("\n");
  }
  function links(row: Row) {
    const result: { to: string; label: string }[] = [];
    const ref = text(row.referenceId),
      type = text(row.referenceType);
    const planId = text(row.planId) || (type === "MAINTENANCE_PLAN" ? ref : "");
    const taskId = text(row.taskId) || (type === "MAINTENANCE_TASK" ? ref : "");
    if (taskId && recordKind !== "task")
      result.push({
        to: base + "/maintenance/" + taskId + "?kind=task",
        label: "Xem công việc và kết quả bảo trì",
      });
    if (planId && recordKind !== "plan")
      result.push({
        to: base + "/maintenance/" + planId + "?kind=plan",
        label: "Kế hoạch bảo trì",
      });
    if (ref && type === "SERVICE_REQUEST")
      result.push({
        to: (customer ? "/portal/requests/" : "/app/service-requests/") + ref,
        label: "Yêu cầu dịch vụ",
      });
    if (ref && type === "WORK_ORDER" && !customer)
      result.push({ to: "/app/work-orders/" + ref, label: "Lệnh công việc" });
    return result;
  }
  function changes(row: Row) {
    const value = record(row.changes),
      fields = Object.keys(record(value.fields)).length
        ? record(value.fields)
        : value;
    return visibleChangeFields
      ? Object.fromEntries(
          Object.entries(fields).filter(([key]) =>
            visibleChangeFields.has(key),
          ),
        )
      : fields;
  }
  return (
    <>
      <div
        className="history-table-scroll"
        role="region"
        aria-label={label}
        tabIndex={0}
      >
        <table
          className={
            "history-table" + (showCustomer ? " history-table--ownership" : "")
          }
        >
          <thead>
            <tr>
              <th scope="col">Thời gian</th>
              {!recordKind && <th scope="col">Thiết bị</th>}
              <th scope="col">Hoạt động</th>
              {showCustomer && <th scope="col">Khách hàng / cơ sở</th>}
              <th scope="col">Người thực hiện</th>
              {!recordKind && <th scope="col">Nội dung / lý do</th>}
              <th scope="col">{recordKind ? "Thao tác" : "Chi tiết"}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((row, index) => {
              const tally = record(record(record(row.changes).checklistSummary).after);
              const occurred = row.occurredAt ?? row.changedAt ?? row.createdAt;
              const recorded = row.recordedAt ?? row.createdAt;
              const note = notes(row),
                related = links(row);
              return (
                <tr key={rowKey(row, index)}>
                  <td>
                    <time dateTime={String(occurred ?? "")}>
                      {time(occurred)}
                    </time>
                    {!recordKind && recorded && String(recorded) !== String(occurred) ? (
                      <small>Ghi nhận {time(recorded)}</small>
                    ) : null}
                  </td>
                  {!recordKind && <td>{equipment(row)}</td>}
                  <td>
                    <strong>
                      {eventLabel(row.eventType ?? row.newStatus ?? row.status)}
                    </strong>
                    {typeof tally.total === "number" && (
                      <small>{[
                        tally.total + " hạng mục",
                        tally.passed && tally.passed + " đạt",
                        tally.failed && tally.failed + " không đạt",
                        tally.skipped && tally.skipped + " không áp dụng",
                        tally.done && tally.done + " đã thực hiện",
                      ].filter(Boolean).join(" · ")}</small>
                    )}
                    {!recordKind && text(record(row.context).planName) && (
                      <small>{maintenanceLabel(text(record(row.context).planName))}</small>
                    )}
                    {recordKind && note && (
                      <small className="history-table-note" title={note}>{note}</small>
                    )}
                    {recordKind && related[0] && (
                      <Link className="ws-text-link" to={related[0].to}>
                        {recordKind === "plan" ? "Xem công việc" : "Xem kế hoạch"}
                      </Link>
                    )}
                  </td>
                  {showCustomer && <td>{ownership(row)}</td>}
                  <td>{actor(row)}</td>
                  {!recordKind && <td>
                    <p className="history-table-note" title={note}>
                      {note || "Không có ghi chú"}
                    </p>
                    {row.completeness === "LEGACY_SUMMARY" && (
                      <small>Dữ liệu cũ chưa đầy đủ</small>
                    )}
                  </td>}
                  <td>
                    <div className="history-table-actions">
                      <button
                        type="button"
                        className="ws-button ws-button--secondary"
                        onClick={() => select(rowKey(row, index))}
                        aria-label={
                          "Xem chi tiết " +
                          eventLabel(
                            row.eventType ?? row.newStatus ?? row.status,
                          )
                        }
                      >
                        <Eye size={15} aria-hidden="true" />
                        {recordKind ? "Chi tiết" : "Xem"}
                      </button>
                      {!recordKind && related[0] && <Link to={related[0].to}>Mở hồ sơ</Link>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {selected && (
        <AdminDialog
          title={eventLabel(
            selected.eventType ?? selected.newStatus ?? selected.status,
          )}
          close={() => select(null)}
          className="history-event-dialog"
        >
          <div className="history-event-body">
            <dl className="history-event-facts">
              <div>
                <dt>Thời điểm xảy ra</dt>
                <dd>
                  {time(
                    selected.occurredAt ??
                      selected.changedAt ??
                      selected.createdAt,
                  )}
                </dd>
              </div>
              <div>
                <dt>Thời điểm ghi nhận</dt>
                <dd>{time(selected.recordedAt ?? selected.createdAt)}</dd>
              </div>
              <div>
                <dt>Thiết bị</dt>
                <dd>{equipment(selected)}</dd>
              </div>
              <div>
                <dt>Người thực hiện</dt>
                <dd>{actor(selected)}</dd>
              </div>
              {showCustomer && (
                <div>
                  <dt>Khách hàng / cơ sở</dt>
                  <dd>{ownership(selected)}</dd>
                </div>
              )}
            </dl>
            {notes(selected) && (
              <section>
                <h3>Nội dung / lý do</h3>
                <p className="history-event-note">{notes(selected)}</p>
              </section>
            )}
            {Object.keys(changes(selected)).length > 0 && (
              <section>
                <h3>Thông tin đã thay đổi</h3>
                <div className="history-event-changes">
                  <BusinessChanges data={changes(selected)} />
                </div>
              </section>
            )}
            {Object.keys(record(selected.context)).length > 0 && (
              <details className="sd-history-details">
                <summary>Thông tin lưu cùng sự kiện</summary>
                <BusinessValues data={selected.context} />
              </details>
            )}
            {selected.completeness === "LEGACY_SUMMARY" && (
              <p className="history-table-muted">
                Lịch sử cũ chưa có đầy đủ chi tiết.
              </p>
            )}
            {links(selected).length > 0 && (
              <nav className="history-event-links" aria-label="Hồ sơ nguồn">
                {links(selected).map((link) => (
                  <Link
                    className="ws-button ws-button--secondary"
                    key={link.to}
                    to={link.to}
                  >
                    {link.label}
                  </Link>
                ))}
              </nav>
            )}
          </div>
        </AdminDialog>
      )}
    </>
  );
}
