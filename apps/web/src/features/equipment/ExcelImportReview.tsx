import { useState, type ReactNode } from "react";
import { StatusBadge } from "../../components/Badges";
import { DirectoryPagination } from "../../routes/registration-shared";

export type ExcelReviewRow = {
  row: number;
  label: string;
  details?: ReactNode;
  status: string;
  issues?: string[];
};

export function ExcelImportReview({ rows }: { rows: ExcelReviewRow[] }) {
  const [page, setPage] = useState(1);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const invalid = rows.filter((row) => row.issues?.length);
  const validCount = rows.length - invalid.length;
  const shown = errorsOnly ? invalid : rows;
  return (
    <section className="excel-import-review" aria-label="Kết quả đối chiếu">
      <h3>Kết quả đối chiếu</h3>
      <p role="status">{validCount} hợp lệ · {invalid.length} cần sửa</p>
      <div className="excel-import-review-table" role="region" aria-label="Thống kê đối chiếu" tabIndex={0}>
        <table className="excel-import-review-summary">
          <caption>Thống kê đối chiếu</caption>
          <thead><tr><th scope="col">Kết quả</th><th scope="col">Số dòng</th></tr></thead>
          <tbody>
            <tr><th scope="row">Hợp lệ</th><td>{validCount}</td></tr>
            <tr><th scope="row">Cần sửa</th><td>{invalid.length}</td></tr>
          </tbody>
        </table>
      </div>
      {validCount > 0 && invalid.length > 0 && (
        <label className="excel-import-review-filter">
          <input type="checkbox" checked={errorsOnly} onChange={(event) => {
            setErrorsOnly(event.target.checked);
            setPage(1);
          }} /> Chỉ hiện dòng cần sửa
        </label>
      )}
      <div className="excel-import-review-table" role="region" aria-label="Chi tiết đối chiếu" tabIndex={0}>
        <table className="excel-import-review-details">
          <caption>Chi tiết đối chiếu</caption>
          <thead><tr><th scope="col">Dòng Excel</th><th scope="col">Nội dung</th><th scope="col">Kết quả</th><th scope="col">Thông tin cần sửa</th></tr></thead>
          <tbody>
            {shown.slice((page - 1) * 20, page * 20).map((row) => (
              <tr key={row.row}>
                <td>{row.row}</td>
                <td><strong>{row.label}</strong>{row.details && <small>{row.details}</small>}</td>
                <td><StatusBadge status={row.issues?.length ? "AWAITING_INFO" : "ACTIVE"} label={row.status} /></td>
                <td>{row.issues?.length ? <ul>{row.issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length > 20 && <DirectoryPagination page={page} total={shown.length} label="dòng" onChange={setPage} />}
    </section>
  );
}
