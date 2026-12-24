import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Eye, Upload } from "lucide-react";
import { StatusBadge } from "../components/Badges";
import TableToolbar from "../features/workspace/TableToolbar";
import { ServiceCard } from "../features/workspace/ServiceDetailUI";
import { useSession } from "../auth/session";
import { useDirectory, type DirectoryRow } from "./registration-data";
import {
  DirectoryPagination,
  LoadState,
  SetupPage,
} from "./registration-shared";
import { ServiceCatalogueImportDialog } from "./ServiceCatalogueImportDialog";
import { ServiceModelDetail } from "./ServiceModelDetail";
import { DemoPackageButton } from "./DemoPackageButton";
import type { Page } from "../types/domain";
import "./equipment-registration.css";
import "./service-catalogue.css";

const tabs = [
  { key: "manufacturers", label: "Tất cả hãng" },
  { key: "categories", label: "Tất cả loại" },
  { key: "models", label: "Tất cả model" },
] as const;
type CatalogueModel = DirectoryRow & {
  equipmentCount: number;
  manufacturerName?: string;
  categoryName?: string;
  category?: string;
};
const pathFor = (values: Record<string, string>) =>
  `/app/service-catalogue?${new URLSearchParams(values)}`;

export function ServiceCataloguePage() {
  const { profile } = useSession();
  const canWrite = !!profile?.roles.some((role) =>
    ["TENANT_ADMIN", "SERVICE_MANAGER"].includes(role),
  );
  const [params, setParams] = useSearchParams();
  const view =
    tabs.find((tab) => tab.key === params.get("view"))?.key ?? "manufacturers";
  const modelId = params.get("modelId") || "",
    manufacturerId = params.get("manufacturerId") || "",
    categoryId = params.get("categoryId") || "";
  const manufacturerName = params.get("manufacturerName") || "Hãng đã chọn",
    categoryName = params.get("categoryName") || "Loại đã chọn";
  const q = params.get("q") || "",
    page = Math.max(1, Math.floor(Number(params.get("page")) || 1));
  const [revision, refresh] = useState(0),
    [importing, setImporting] = useState(false);
  const summary = useDirectory<Record<(typeof tabs)[number]['key'], number>>(
    "assetM2",
    modelId ? null : "/equipment-catalog/summary",
    revision,
  );
  const query = new URLSearchParams({ q });
  if (manufacturerId) query.set("manufacturerId", manufacturerId);
  const manufacturers = useDirectory<DirectoryRow[]>(
    "assetM2",
    !modelId && view === "manufacturers"
      ? `/equipment-catalog/manufacturers?${new URLSearchParams({ q })}`
      : null,
    revision,
  );
  const categories = useDirectory<DirectoryRow[]>(
    "assetM2",
    !modelId && view === "categories"
      ? `/equipment-catalog/categories?${query}`
      : null,
    revision,
  );
  const modelQuery = new URLSearchParams({
    page: String(page),
    pageSize: "20",
    q,
  });
  if (manufacturerId) modelQuery.set("manufacturerId", manufacturerId);
  if (categoryId) modelQuery.set("categoryId", categoryId);
  const models = useDirectory<Page<CatalogueModel>>(
    "assetM2",
    !modelId && view === "models" ? `/equipment-models?${modelQuery}` : null,
    revision,
  );
  const taxonomy = view === "manufacturers" ? manufacturers : categories;
  const entries =
    view === "models"
      ? (models.value?.items ?? [])
      : (taxonomy.value ?? []).slice((page - 1) * 20, page * 20);
  const total =
    view === "models"
      ? (models.value?.total ?? 0)
      : (taxonomy.value?.length ?? 0);
  const state = view === "models" ? models : taxonomy;
  const backParams = new URLSearchParams(params);
  backParams.delete("modelId");
  backParams.set("view", "models");
  function filter(values: Record<string, string>) {
    const next = new URLSearchParams(params);
    next.delete("modelId");
    next.delete("page");
    Object.entries(values).forEach(([key, value]) =>
      value ? next.set(key, value) : next.delete(key),
    );
    setParams(next, { replace: true });
  }
  function categoryHref(row: DirectoryRow) {
    return pathFor({
      view: "categories",
      manufacturerId: row.id,
      manufacturerName: row.name,
    });
  }
  function modelsHref(row: DirectoryRow) {
    return pathFor({
      view: "models",
      categoryId: row.id,
      categoryName: row.name,
      ...(manufacturerId ? { manufacturerId, manufacturerName } : {}),
    });
  }
  function modelHref(id: string) {
    const next = new URLSearchParams(params);
    next.set("view", "models");
    next.set("modelId", id);
    return `/app/service-catalogue?${next}`;
  }
  if (modelId)
    return (
      <ServiceModelDetail
        key={modelId}
        modelId={modelId}
        back={
          params.get("from") === "desk"
            ? "/dashboard?tab=model-setup"
            : `/app/service-catalogue?${backParams}`
        }
      />
    );
  return (
    <SetupPage
      title="Chính sách và gói dịch vụ"
      description="Tra cứu hãng, loại và model để xem bảo hành, cấu hình gói bảo trì."
      wide
      className="service-catalogue-page"
      actions={
        canWrite && (
          <>
            {import.meta.env.DEV && profile?.roles.includes("SERVICE_MANAGER") && (
              <DemoPackageButton onCreated={() => refresh((v) => v + 1)} />
            )}
            <button
              type="button"
              className="ws-button"
              onClick={() => setImporting(true)}
            >
              <Upload size={16} aria-hidden="true" />
              Nhập model và bảo hành
            </button>
          </>
        )
      }
    >
      <div className="equipment-summary service-catalogue-summary" aria-label="Tổng số danh mục">
        {([
          ["manufacturers", "Hãng sản xuất"],
          ["categories", "Loại thiết bị"],
          ["models", "Model thiết bị"],
        ] as const).map(([key, label]) => (
          <div className="equipment-summary__card" key={key}>
            <span>{label}</span>
            <strong>{summary.loading ? "…" : typeof summary.value?.[key] === "number" ? summary.value[key].toLocaleString("vi-VN") : "—"}</strong>
            <small>{summary.error ? "Chưa tải được số liệu" : "Toàn bộ danh mục"}</small>
          </div>
        ))}
      </div>
      <nav
        className="registration-catalog-nav service-catalogue-nav"
        aria-label="Danh mục chính sách và gói dịch vụ"
      >
        {tabs.map((tab) => (
          <Link
            key={tab.key}
            to={pathFor({ view: tab.key })}
            aria-current={view === tab.key ? "page" : undefined}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      <ServiceCard
        title={
          view === "manufacturers"
            ? "Danh sách hãng"
            : view === "categories"
              ? "Danh sách loại thiết bị"
              : "Danh sách model"
        }
        flushBody
      >
        {(manufacturerId || categoryId) && (
          <div className="service-catalogue-scope">
            {manufacturerId && (
              <span>
                Hãng: <strong>{manufacturerName}</strong>
              </span>
            )}
            {categoryId && (
              <span>
                Loại: <strong>{categoryName}</strong>
              </span>
            )}
            <Link to={pathFor({ view })}>Bỏ lọc, xem tất cả</Link>
          </div>
        )}
        <TableToolbar
          key={`${view}:${manufacturerId}:${categoryId}`}
          query={q}
          onQuery={(value) => filter({ q: value })}
          placeholder={
            view === "manufacturers"
              ? "Tìm tên hoặc mã hãng…"
              : view === "categories"
                ? "Tìm tên hoặc mã loại…"
                : "Tìm tên, mã model, hãng hoặc loại…"
          }
          onReset={() => filter({ q: "" })}
        />
        {(state.loading || state.error) && (
          <div className="service-catalogue-state">
            <LoadState {...state} />
          </div>
        )}
        {state.value && (
          <>
            <div
              className="service-catalogue-table service-catalogue-directory"
              role="region"
              aria-label="Bảng danh mục chính sách"
              tabIndex={0}
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">
                      {view === "manufacturers"
                        ? "Hãng sản xuất"
                        : view === "categories"
                          ? "Loại thiết bị"
                          : "Model"}
                    </th>
                    {view === "models" ? (
                      <>
                        <th scope="col">Hãng sản xuất</th>
                        <th scope="col">Loại thiết bị</th>
                        <th
                          scope="col"
                          className="service-catalogue-device-count"
                        >
                          Số thiết bị
                        </th>
                      </>
                    ) : (
                      <th scope="col">Mã</th>
                    )}
                    <th scope="col">Trạng thái</th>
                    <th
                      scope="col"
                      className="service-catalogue-table__actions"
                    >
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((row) => {
                    const model = row as CatalogueModel;
                    const href =
                      view === "manufacturers"
                        ? categoryHref(row)
                        : view === "categories"
                          ? modelsHref(row)
                          : modelHref(row.id);
                    const action =
                      view === "manufacturers"
                        ? "Xem loại thiết bị"
                        : view === "categories"
                          ? "Xem model"
                          : "Xem chính sách và gói dịch vụ";
                    return (
                      <tr key={row.id}>
                        <td>
                          <Link
                            className="service-catalogue-row-link"
                            to={href}
                          >
                            {row.name}
                          </Link>
                          {view === "models" && <small>{row.modelCode}</small>}
                        </td>
                        {view === "models" ? (
                          <>
                            <td>
                              {model.manufacturerName ||
                                model.manufacturer ||
                                "Chưa có"}
                            </td>
                            <td>
                              {model.categoryName ||
                                model.category ||
                                "Chưa có"}
                            </td>
                            <td className="service-catalogue-device-count">
                              {model.equipmentCount ?? 0}
                            </td>
                          </>
                        ) : (
                          <td>{row.code}</td>
                        )}
                        <td>
                          <StatusBadge status={row.status || "INACTIVE"} />
                        </td>
                        <td className="service-catalogue-table__actions">
                          <Link
                            to={href}
                            className="row-icon-action"
                            title={action}
                            aria-label={`${action}: ${row.name}`}
                          >
                            {view === "models" ? (
                              <Eye size={17} aria-hidden="true" />
                            ) : (
                              <ArrowRight size={17} aria-hidden="true" />
                            )}
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                  {!entries.length && (
                    <tr>
                      <td
                        colSpan={view === "models" ? 6 : 4}
                        className="service-catalogue-empty"
                      >
                        {q
                          ? "Không có kết quả phù hợp với từ khóa."
                          : manufacturerId || categoryId
                            ? "Chưa có dữ liệu trong hãng hoặc loại đã chọn."
                            : "Chưa có dữ liệu danh mục. Nhập file model và bảo hành để bắt đầu."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <DirectoryPagination
              page={page}
              total={total}
              label={
                view === "manufacturers"
                  ? "hãng"
                  : view === "categories"
                    ? "loại"
                    : "model"
              }
              onChange={(value) => {
                const next = new URLSearchParams(params);
                next.set("page", String(value));
                setParams(next);
              }}
            />
          </>
        )}
      </ServiceCard>
      {importing && canWrite && (
        <ServiceCatalogueImportDialog
          close={() => setImporting(false)}
          onImported={() => refresh((v) => v + 1)}
        />
      )}
    </SetupPage>
  );
}
