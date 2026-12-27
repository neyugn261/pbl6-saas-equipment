import { maintenanceLabel } from "./maintenance-label";
import { Eye, FilePenLine, MapPin, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { StatusBadge } from "../../components/Badges";
import type { EquipmentRecord } from "../../types/domain";
import { equipmentLifecycleLabel } from "../workspace/service-detail-data";

export default function EquipmentGridRow({
  item,
  portal,
  siteManager = false,
  onSiteAction,
  canManage,
  columns,
  selected,
  onSelect,
  receipt,
  maintenanceAction,
}: {
  receipt?: ReactNode;
  maintenanceAction?: ReactNode;
  item: EquipmentRecord;
  portal: boolean;
  siteManager?: boolean;
  onSiteAction?: (action: "move" | "report") => void;
  canManage: boolean;
  columns: string[];
  selected: boolean;
  onSelect: (checked: boolean) => void;
}) {
  const maintenance = item.maintenanceChoice;
  const frequencyUnit = (
    { DAY: "ngày", WEEK: "tuần", MONTH: "tháng", YEAR: "năm" } as Record<
      string,
      string
    >
  )[maintenance?.frequencyUnit ?? ""];
  const detailPath = siteManager
    ? `/portal/site-info?equipment=${encodeURIComponent(item.id)}`
    : `${portal ? "/portal" : "/app"}/equipment/${item.id}`;
  const cells: Record<string, { label: string; content: ReactNode }> = {
    branches: {
      label: "Chi nhánh bán / phục vụ",
      content: (
        <div className="equipment-status-cell">
          <span>Bán: {item.soldBranchDisplay?.name ?? "Chưa ghi nhận"}</span>
          <span>
            Phụ trách riêng:{" "}
            {item.serviceBranchDisplay?.name ?? "Theo địa điểm / chi nhánh bán"}
          </span>
        </div>
      ),
    },
    batch: {
      label: "Lô tiếp nhận",
      content: (
        <div className="equipment-status-cell">
          <strong>
            {portal && item.batchCode === undefined
              ? "Chưa có dữ liệu lô"
              : item.batchCode || "Chưa ghi nhận lô"}
          </strong>
          {item.sellerImport?.documentNo && (
            <small>{item.sellerImport.documentNo}</small>
          )}
        </div>
      ),
    },
    handover: {
      label: "Ngày bàn giao",
      content: (
        <div className="equipment-status-cell">
          <span>{item.handoverDate || "Chưa ghi nhận"}</span>
          {item.sellerImport?.handoverStatus && (
            <small>
              {item.sellerImport.handoverStatus === "DELIVERED"
                ? "Đã giao theo bên bán"
                : "Chờ bên bán giao"}
            </small>
          )}
        </div>
      ),
    },
    maintenance: {
      label: "Gói bảo trì đã chọn",
      content: (
        <div className="equipment-maintenance-cell">
          {maintenance?.status === "YES" ? (
            <>
              <strong>{maintenance.packageCode || "Có cam kết bảo trì"}</strong>
              {maintenance.name && (
                <small>{maintenanceLabel(maintenance.name)}</small>
              )}
              {maintenance.packageRevision && (
                <small>Phiên bản {maintenance.packageRevision}</small>
              )}
              {maintenance.frequencyValue && frequencyUnit && (
                <small>
                  Mỗi {maintenance.frequencyValue} {frequencyUnit} một lần
                </small>
              )}
            </>
          ) : (
            <span>
              {maintenance?.status === "NO"
                ? "Không chọn gói"
                : "Chưa ghi nhận"}
            </span>
          )}
          {maintenanceAction}
        </div>
      ),
    },
    context: {
      label: "Khách hàng / vị trí",
      content: (
        <>
          <strong>
            {item.customerDisplay
              ? `${item.customerDisplay.code ? `${item.customerDisplay.code} · ` : ""}${item.customerDisplay.name}`
              : "Tên khách hàng chưa sẵn sàng"}
          </strong>
          <span>
            {item.siteDisplay
              ? `${item.siteDisplay.code ? `${item.siteDisplay.code} · ` : ""}${item.siteDisplay.name}`
              : "Tên cơ sở chưa sẵn sàng"}
          </span>
          {item.siteDisplay?.address && (
            <small>{item.siteDisplay.address}</small>
          )}
          {item.locationDisplay && (
            <span>
              Vị trí:{" "}
              {item.locationDisplay.code
                ? `${item.locationDisplay.code} · `
                : ""}
              {item.locationDisplay.name}
            </span>
          )}
        </>
      ),
    },
    serial: { label: "Số sê-ri", content: item.serialNumber },
    dates: {
      label: "Mua / bàn giao / lắp đặt",
      content: (
        <>
          <span>
            <b>Mua</b>
            {item.purchaseDate || "Chưa ghi nhận"}
          </span>
          <span>
            <b>Bàn giao</b>
            {item.handoverDate || "Chưa ghi nhận"}
          </span>
          <span>
            <b>Lắp đặt</b>
            {item.installationDate || "Chưa ghi nhận"}
          </span>
        </>
      ),
    },
    warranty: {
      label: "Hiệu lực bảo hành",
      content: item.warranty?.result ? (
        <div className="equipment-warranty-cell">
          <StatusBadge
            status={item.warranty.result}
            label={
              item.warranty.result === "NO_WARRANTY"
                ? item.sellerImport?.warrantyStatus === "NO"
                  ? "Không kèm bảo hành"
                  : item.sellerImport?.warrantyStatus === "YES"
                    ? "Chưa có hiệu lực"
                    : "Chưa ghi nhận bảo hành"
                : undefined
            }
          />
          {item.warranty.endDate && <small>Đến {item.warranty.endDate}</small>}
        </div>
      ) : (
        "Chưa có dữ liệu"
      ),
    },
    status: {
      label: "Trạng thái",
      content: (
        <div className="equipment-status-cell">
          <StatusBadge
            status={item.status}
            label={
              item.pendingReceipt
                ? "Chờ bàn giao"
                : equipmentLifecycleLabel(item.status)
            }
          />
          {receipt}
        </div>
      ),
    },
  };
  const draft = item.registrationStatus === "DRAFT";
  return (
    <tr>
      <td>
        <input
          type="checkbox"
          aria-label={`Chọn ${item.assetCode}`}
          checked={selected}
          onChange={(event) => onSelect(event.target.checked)}
        />
      </td>
      <td className="equipment-grid__identity">
        <Link
          to={detailPath}
          aria-label={`Xem chi tiết thiết bị ${item.assetCode}`}
        >
          {item.assetCode}
        </Link>
        <strong>
          {item.displayName || item.model?.name || "Thiết bị chưa có tên"}
        </strong>
        <small>
          {[item.model?.manufacturer, item.model?.modelCode]
            .filter(Boolean)
            .join(" · ") ||
            item.model?.name ||
            "Chưa có thông tin model"}
        </small>
        {item.model?.category && <small>{item.model.category}</small>}
      </td>
      {columns
        .filter((key) => cells[key])
        .map((key) => (
          <td
            key={key}
            data-label={cells[key].label}
            className={
              key === "context"
                ? "equipment-context-cell"
                : key === "dates"
                  ? "equipment-dates-cell"
                  : undefined
            }
          >
            {cells[key].content}
          </td>
        ))}
      <td data-label="Thao tác" className="equipment-grid__actions">
        <span
          className={
            portal && onSiteAction ? "equipment-site-actions" : undefined
          }
        >
          <Link
            className="row-icon-action"
            to={detailPath}
            title="Xem chi tiết"
            aria-label={`Xem chi tiết thiết bị ${item.assetCode}`}
          >
            <Eye size={17} aria-hidden="true" />
          </Link>
          {portal && onSiteAction && item.status !== "RETIRED" && (
            <>
              <button
                type="button"
                className="row-icon-action"
                title="Đổi vị trí"
                aria-haspopup="dialog"
                aria-label={`Đổi vị trí ${item.assetCode}`}
                onClick={() => onSiteAction("move")}
              >
                <MapPin size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="row-icon-action"
                title="Báo lỗi"
                aria-haspopup="dialog"
                aria-label={`Báo lỗi ${item.assetCode}`}
                onClick={() => onSiteAction("report")}
              >
                <TriangleAlert size={17} aria-hidden="true" />
              </button>
            </>
          )}
        </span>
        {canManage &&
          !portal &&
          !item.sellerImport &&
          draft &&
          item.registrationId && (
            <Link
              className="row-icon-action"
              title="Tiếp tục hồ sơ"
              aria-label={`Tiếp tục hồ sơ thiết bị ${item.assetCode}`}
              to={`/app/equipment-registrations/${item.registrationId}`}
            >
              <FilePenLine size={17} aria-hidden="true" />
            </Link>
          )}
      </td>
    </tr>
  );
}
