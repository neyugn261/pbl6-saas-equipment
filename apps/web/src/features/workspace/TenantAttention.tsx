import { maintenanceLabel } from "../equipment/maintenance-label";
import { Link, useSearchParams } from "react-router-dom";
import { useState } from "react";
import { useDirectory } from "../../routes/registration-data";
import {
  SetupPage,
  DirectoryPagination,
} from "../../routes/registration-shared";
import { StatusBadge } from "../../components/Badges";
import DirectoryExport from "../../components/DirectoryExport";
import { serviceLabels } from "./service-detail-data";
import type { Page } from "../../types/domain";
import "../../routes/live-administration.css";

type Row = {
  id: string;
  instructionTitle?: string;
  scheduledDate?: string;
  status: string;
  equipmentId?: string;
  workOrderId?: string;
  warehouseId?: string;
  partId?: string;
  quantityAvailable?: string;
  minQuantity?: string;
  shortageQuantity?: string;
  part?: { sku: string; name: string; unit: string };
  warehouse?: { name: string; branchName?: string };
};
export default function TenantAttention() {
  const [params, setParams] = useSearchParams();
  const [revision, refresh] = useState(0);
  const maintenance = params.get("kind") === "maintenance";
  const branch = params.get("branchId") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const branches = useDirectory<Page<{ id: string; name: string }>>(
    "organization",
    "/branches?pageSize=100",
  );
  const area = maintenance ? "maintenance" : "inventory";
  const base = maintenance
    ? "/maintenance-tasks?overdue=true"
    : "/stocks?lowStock=true";
  const filter =
    base + (branch ? "&branchId=" + encodeURIComponent(branch) : "");
  const data = useDirectory<Page<Row>>(
    area,
    filter + "&pageSize=20&page=" + page,
    revision,
  );
  const title = maintenance ? "Bảo trì quá hạn" : "Tồn kho dưới định mức";
  function change(key: string, value: string) {
    setParams((old) => {
      const next = new URLSearchParams(old);
      next.delete("page");
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    });
  }
  return (
    <SetupPage
      title={title}
      className="portal-org"
      wide
      back={{
        to:
          "/app/dashboard" +
          (branch ? "?branchId=" + encodeURIComponent(branch) : ""),
        label: "Tổng quan doanh nghiệp",
      }}
    >
      <section className="m1-card registration-directory">
        <div className="ws-toolbar management-toolbar">
          <label>
            Cơ sở
            <select
              value={branch}
              disabled={branches.loading || !!branches.error}
              onChange={(e) => change("branchId", e.target.value)}
            >
              <option value="">Toàn doanh nghiệp</option>
              {branches.value?.items.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <button
            className="ws-button ws-button--secondary"
            onClick={() => refresh((x) => x + 1)}
          >
            Làm mới
          </button>
          <DirectoryExport
            area={area}
            path={filter}
            enrich={maintenance ? async rows => rows.map(row => ({
              ...row,
              instructionTitle: maintenanceLabel(String(row.instructionTitle ?? "")),
            })) : undefined}
            filename={maintenance ? "bao-tri-qua-han" : "ton-duoi-dinh-muc"}
            columns={
              maintenance
                ? [
                    { key: "instructionTitle", label: "Công việc" },
                    { key: "scheduledDate", label: "Ngày đến hạn" },
                    { key: "status", label: "Trạng thái" },
                    { key: "equipmentId", label: "Thiết bị ID" },
                    { key: "workOrderId", label: "Lệnh công việc ID" },
                  ]
                : [
                    { key: "part.sku", label: "Mã phụ tùng" },
                    { key: "part.name", label: "Phụ tùng" },
                    { key: "warehouse.name", label: "Kho" },
                    { key: "quantityAvailable", label: "Khả dụng" },
                    { key: "minQuantity", label: "Tối thiểu" },
                    { key: "shortageQuantity", label: "Thiếu so với định mức" },
                    { key: "part.unit", label: "Đơn vị" },
                  ]
            }
          />
        </div>
        <p className="ws-card-body">
          {maintenance
            ? "Công việc chưa hoàn tất, có ngày đến hạn trước hôm nay theo giờ Việt Nam."
            : "Mỗi dòng là một phụ tùng tại một kho, theo cùng điều kiện cảnh báo của hệ thống kho."}
        </p>
        {(data.error || branches.error) && (
          <p role="alert">{data.error || branches.error}</p>
        )}
        <div className="registration-directory__table admin-directory__table" tabIndex={0}>
          <table>
            <thead>
              <tr>
                {(maintenance
                  ? [
                      "Công việc",
                      "Ngày đến hạn",
                      "Trạng thái",
                      "Hồ sơ liên quan",
                    ]
                  : ["Phụ tùng", "Kho", "Khả dụng / tối thiểu", "Cần bổ sung"]
                ).map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.value?.items.map((x) => (
                <tr key={x.id}>
                  {maintenance ? (
                    <>
                      <td>{maintenanceLabel(x.instructionTitle || "Bảo trì định kỳ")}</td>
                      <td>{x.scheduledDate?.split("-").reverse().join("/")}</td>
                      <td>
                        <StatusBadge
                          status={x.status}
                          label={serviceLabels[x.status]}
                        />
                      </td>
                      <td>
                        {x.workOrderId ? (
                          <Link to={"/app/work-orders/" + x.workOrderId}>
                            Mở lệnh công việc
                          </Link>
                        ) : x.equipmentId ? (
                          <Link
                            to={
                              "/app/equipment/" +
                              x.equipmentId +
                              "/maintenance-tasks"
                            }
                          >
                            Mở lịch bảo trì thiết bị
                          </Link>
                        ) : (
                          "—"
                        )}
                      </td>
                    </>
                  ) : (
                    <>
                      <td>
                        <Link
                          to={
                            "/app/inventory/warehouses/" +
                            x.warehouseId +
                            "/parts/" +
                            x.partId
                          }
                        >
                          {x.part?.name}
                        </Link>
                        <small>{x.part?.sku}</small>
                      </td>
                      <td>
                        <Link
                          to={
                            "/app/inventory/warehouses/" +
                            x.warehouseId +
                            "?lowStock=true"
                          }
                        >
                          {x.warehouse?.name}
                        </Link>
                        <small>{x.warehouse?.branchName}</small>
                      </td>
                      <td>
                        {x.quantityAvailable} / {x.minQuantity}
                        <small>{x.part?.unit}</small>
                      </td>
                      <td>
                        {x.shortageQuantity} {x.part?.unit}
                      </td>
                    </>
                  )}
                </tr>
              ))}
              {!data.value?.items.length && (
                <tr>
                  <td colSpan={4}>
                    {data.loading
                      ? "Đang tải…"
                      : data.error
                        ? "Chưa tải được dữ liệu."
                        : "Không có dữ liệu phù hợp."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <DirectoryPagination
          page={page}
          total={data.value?.total ?? 0}
          label={maintenance ? "công việc" : "dòng tồn"}
          onChange={(n) => change("page", String(n))}
        />
      </section>
    </SetupPage>
  );
}
