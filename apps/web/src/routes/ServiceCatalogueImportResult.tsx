import { StatusBadge } from "../components/Badges";
import { Link } from "react-router-dom";

export type CatalogueImportResult = {
  summary: {
    manufacturersCreated: number;
    categoriesCreated: number;
    modelsCreated: number;
    modelsExisting: number;
    warrantiesCreated: number;
    warrantiesUpdated: number;
    warrantiesUnchanged: number;
  };
  manufacturersCreated: { id: string; code: string; name: string }[];
  categoriesCreated: { id: string; code: string; name: string }[];
  results: {
    row: number;
    modelId: string;
    modelCode: string;
    modelName: string;
    modelStatus: "CREATED" | "EXISTING";
    warrantyStatus: "CREATED" | "UPDATED" | "UNCHANGED";
    policyCode: string;
    policyVersion: string;
    previousPolicy?: { code: string; version: string };
  }[];
};

export function ServiceCatalogueImportResult({
  result,
  fileName,
}: {
  result: CatalogueImportResult;
  fileName: string;
}) {
  const { summary } = result;
  return (
    <section
      className="service-catalogue-import-result"
      aria-label="Kết quả nhập danh mục"
    >
      <p role="status">
        <strong>Đã nhập {result.results.length} model</strong> từ {fileName}
      </p>
      {summary.modelsCreated > 0 && (
        <div className="service-catalogue-import-next" role="status">
          <div>
            <strong>Đã thêm lô {summary.modelsCreated} model mới</strong>
            <p>Bổ sung gói bảo trì và kế hoạch công việc cho các model mới.</p>
          </div>
          <Link
            className="ws-button ws-button--secondary"
            to="/dashboard?tab=model-setup"
          >
            Đến Bàn làm việc
          </Link>
        </div>
      )}
      <div
        className="service-catalogue-import-table"
        role="region"
        aria-label="Thống kê nhập danh mục"
        tabIndex={0}
      >
        <table className="service-catalogue-import-summary">
          <caption>Thống kê kết quả</caption>
          <thead>
            <tr>
              <th scope="col">Danh mục</th>
              <th scope="col">Tạo mới</th>
              <th scope="col">Đã có / giữ nguyên</th>
              <th scope="col">Cập nhật</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Hãng</th>
              <td>{summary.manufacturersCreated}</td>
              <td>—</td>
              <td>—</td>
            </tr>
            <tr>
              <th scope="row">Loại thiết bị</th>
              <td>{summary.categoriesCreated}</td>
              <td>—</td>
              <td>—</td>
            </tr>
            <tr>
              <th scope="row">Model</th>
              <td>{summary.modelsCreated}</td>
              <td>{summary.modelsExisting}</td>
              <td>—</td>
            </tr>
            <tr>
              <th scope="row">Chính sách bảo hành</th>
              <td>{summary.warrantiesCreated}</td>
              <td>{summary.warrantiesUnchanged}</td>
              <td>{summary.warrantiesUpdated}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="service-catalogue-hint">
        Model đã có vẫn có thể được cập nhật bảo hành; hai kết quả được thống kê
        riêng.
      </p>
      {summary.modelsCreated === 0 &&
        summary.warrantiesCreated === 0 &&
        summary.warrantiesUpdated === 0 && (
          <p>
            Model và bảo hành trong file đã có trong hệ thống. Không tạo trùng
            dữ liệu.
          </p>
        )}
      <div
        className="service-catalogue-import-table"
        role="region"
        aria-label="Chi tiết model và bảo hành đã nhập"
        tabIndex={0}
      >
        <table className="service-catalogue-import-models">
          <caption>Chi tiết model và bảo hành</caption>
          <thead>
            <tr>
              <th scope="col">Dòng</th>
              <th scope="col">Model</th>
              <th scope="col">Kết quả model</th>
              <th scope="col">Chính sách bảo hành</th>
              <th scope="col">Phiên bản</th>
              <th scope="col">Kết quả bảo hành</th>
            </tr>
          </thead>
          <tbody>
            {result.results.map((row) => (
              <tr key={row.row}>
                <td>{row.row}</td>
                <td>
                  <strong>{row.modelName}</strong>
                  <small>{row.modelCode}</small>
                </td>
                <td>
                  <StatusBadge
                    status={
                      row.modelStatus === "CREATED" ? "ACTIVE" : "EXISTING"
                    }
                    label={row.modelStatus === "CREATED" ? "Tạo mới" : "Đã có"}
                  />
                </td>
                <td>{row.policyCode}</td>
                <td>
                  {row.previousPolicy ? (
                    <>
                      <span className="service-catalogue-version-change">
                        {row.previousPolicy.version}{" "}
                        <span aria-label="chuyển sang">→</span>{" "}
                        {row.policyVersion}
                      </span>
                      {row.previousPolicy.code !== row.policyCode && (
                        <small>Mã cũ: {row.previousPolicy.code}</small>
                      )}
                    </>
                  ) : (
                    row.policyVersion
                  )}
                </td>
                <td>
                  <StatusBadge
                    status={
                      row.warrantyStatus === "UNCHANGED"
                        ? "UNCHANGED"
                        : "ACTIVE"
                    }
                    label={
                      row.warrantyStatus === "UPDATED"
                        ? "Cập nhật"
                        : row.warrantyStatus === "CREATED"
                          ? "Tạo mới"
                          : "Giữ nguyên"
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(
        [
          ["Hãng tạo mới", result.manufacturersCreated],
          ["Loại tạo mới", result.categoriesCreated],
        ] as const
      ).map(
        ([title, items]) =>
          items.length > 0 && (
            <details key={title} className="service-catalogue-import-additions">
              <summary>
                {title}: {items.length}
              </summary>
              <div
                className="service-catalogue-import-table"
                role="region"
                aria-label={title}
                tabIndex={0}
              >
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Mã</th>
                      <th scope="col">Tên</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.id}>
                        <td>{item.code}</td>
                        <td>{item.name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ),
      )}
    </section>
  );
}
