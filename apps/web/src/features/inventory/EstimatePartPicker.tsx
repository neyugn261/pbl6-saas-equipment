import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { Page } from "../../types/domain";
import { isPricedPart, type CatalogPart } from "./estimate-part-lines";
import { priceText } from "./prices";

type StockRow = { quantityAvailable: string };

/**
 * Catalogue search for an estimate PART line. Shows the standard price that
 * will be quoted and the stock available in the caller's branch warehouses
 * (advisory only: quoting never reserves stock).
 */
export default function EstimatePartPicker({
  modelId,
  selectedId,
  selectedLabel,
  unit,
  disabled,
  onSelect,
}: {
  modelId?: string;
  selectedId?: string | null;
  selectedLabel?: string;
  unit?: string | null;
  disabled?: boolean;
  onSelect: (part: CatalogPart) => void;
}) {
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [compatibleOnly, setCompatibleOnly] = useState(Boolean(modelId));
  const [result, setResult] = useState<{
    key: string;
    items: CatalogPart[];
    error?: string;
  }>({ key: "", items: [] });
  const [stock, setStock] = useState<{
    partId: string;
    available?: number;
    error?: boolean;
  } | null>(null);
  const filter =
    compatibleOnly && modelId
      ? `&compatibleModelId=${encodeURIComponent(modelId)}`
      : "";
  const search = submitted ? `&q=${encodeURIComponent(submitted)}` : "";
  const key = `${search}|${filter}`;
  useEffect(() => {
    let active = true;
    api
      .inventory<Page<CatalogPart>>(
        `/parts?status=ACTIVE&pageSize=20${search}${filter}`,
      )
      .then(
        (page) => {
          if (active) setResult({ key, items: page.items });
        },
        () => {
          if (active)
            setResult({
              key,
              items: [],
              error: "Chưa tải được danh mục phụ tùng. Thử tìm lại.",
            });
        },
      );
    return () => {
      active = false;
    };
  }, [key, search, filter]);
  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    api
      .inventory<Page<StockRow>>(
        `/stocks?partId=${encodeURIComponent(selectedId)}&pageSize=50`,
      )
      .then(
        (page) => {
          if (active)
            setStock({
              partId: selectedId,
              available: page.items.reduce(
                (sum, row) => sum + Number(row.quantityAvailable || 0),
                0,
              ),
            });
        },
        () => {
          if (active) setStock({ partId: selectedId, error: true });
        },
      );
    return () => {
      active = false;
    };
  }, [selectedId]);
  const loading = result.key !== key;
  const runSearch = () => setSubmitted(query.trim());
  const availability =
    !selectedId || stock?.partId !== selectedId
      ? "Đang kiểm tra tồn kho…"
      : stock.error
        ? "Chưa tải được tồn kho; vẫn có thể báo giá."
        : (stock.available ?? 0) > 0
          ? `Khả dụng tại kho chi nhánh: ${stock.available} ${unit ?? ""}`.trim()
          : "Hết hàng tại kho chi nhánh. Vẫn báo giá được; khi thực hiện có thể cần hỗ trợ liên chi nhánh.";
  return (
    <div className="estimate-part-picker">
      {selectedId ? (
        <p className="estimate-part-selected">
          <strong>{selectedLabel}</strong>
          <small>{availability}</small>
        </p>
      ) : (
        <p className="estimate-part-selected">
          Chọn phụ tùng từ danh mục kho. Đơn giá lấy theo giá chuẩn và không
          sửa được.
        </p>
      )}
      <div className="estimate-part-search">
        <input
          type="search"
          aria-label="Tìm phụ tùng"
          placeholder="Tìm theo mã, tên hoặc mã hãng"
          value={query}
          disabled={disabled}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Enter searches instead of submitting the estimate form.
            if (event.key === "Enter") {
              event.preventDefault();
              runSearch();
            }
          }}
        />
        <button type="button" disabled={disabled} onClick={runSearch}>
          Tìm
        </button>
      </div>
      {modelId && (
        <label className="estimate-part-filter">
          <input
            type="checkbox"
            checked={compatibleOnly}
            disabled={disabled}
            onChange={(event) => setCompatibleOnly(event.target.checked)}
          />
          Chỉ phụ tùng tương thích model thiết bị
        </label>
      )}
      {loading ? (
        <p role="status">Đang tải danh mục…</p>
      ) : result.error ? (
        <p role="alert">{result.error}</p>
      ) : !result.items.length ? (
        <p>
          Không có phụ tùng phù hợp.
          {filter ? " Bỏ lọc tương thích để xem toàn bộ danh mục." : ""}
        </p>
      ) : (
        <ul className="estimate-part-results">
          {result.items.map((part) => (
            <li key={part.id}>
              <button
                type="button"
                disabled={disabled || !isPricedPart(part)}
                aria-pressed={part.id === selectedId}
                onClick={() => onSelect(part)}
              >
                <strong>
                  {part.sku} · {part.name}
                </strong>
                <span>
                  {part.standardPrice === null
                    ? "Chưa có giá chuẩn, liên hệ kho cập nhật giá"
                    : `${priceText(part.standardPrice)} / ${part.unit}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
