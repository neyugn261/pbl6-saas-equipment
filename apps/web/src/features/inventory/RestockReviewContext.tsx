import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { getSessionGeneration } from "../../auth/session";
import { errorText } from "../../routes/registration-data";
import { DirectoryPagination } from "../../routes/registration-shared";
import { costMoney } from "../workspace/service-cost-format";
type Line = {
  id: string;
  partId?: string;
  requested: string;
  snapshot: { name: string; sku?: string };
};
type Part = { id: string; costPrice?: string | null };
type Stock = { quantityAvailable: string; minQuantity: string };
export default function RestockReviewContext({
  warehouseId,
  lines,
}: {
  warehouseId: string;
  lines: Line[];
}) {
  const [open, setOpen] = useState(false),
    [page, setPage] = useState(1);
  return (
    <details
      className="restock-review-context"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>Tồn kho hiện tại & giá vốn tham khảo</summary>
      {open && (
        <>
          <ReviewPage
            key={
              warehouseId +
              page +
              JSON.stringify(lines.map((x) => [x.id, x.partId, x.requested]))
            }
            warehouseId={warehouseId}
            lines={lines.slice((page - 1) * 20, page * 20)}
          />
          <DirectoryPagination
            page={page}
            total={lines.length}
            label="hạng mục"
            onChange={setPage}
          />
        </>
      )}
    </details>
  );
}
function ReviewPage({
  warehouseId,
  lines,
}: {
  warehouseId: string;
  lines: Line[];
}) {
  const [state, setState] = useState<{
    loading: boolean;
    error: string;
    parts: Part[];
    stocks: Record<string, Stock | undefined>;
  }>({ loading: true, error: "", parts: [], stocks: {} });
  const key = lines.map((x) => x.partId ?? "").join(",");
  useEffect(() => {
    let active = true;
    const generation = getSessionGeneration();
    const ids = [...new Set(key.split(",").filter(Boolean))];
    void (async () => {
      const parts = ids.length
        ? await api.inventory<{ items: Part[] }>(
            "/parts?" +
              new URLSearchParams({ ids: ids.join(","), pageSize: "100" }),
          )
        : { items: [] };
      const stocks: Record<string, Stock | undefined> = {};
      for (let i = 0; i < ids.length; i += 4) {
        await Promise.all(
          ids.slice(i, i + 4).map(async (id) => {
            const result = await api.inventory<{ items: Stock[] }>(
              "/stocks?" +
                new URLSearchParams({ warehouseId, partId: id, pageSize: "1" }),
            );
            stocks[id] = result.items[0];
          }),
        );
        if (!active || generation !== getSessionGeneration()) return;
      }
      if (active && generation === getSessionGeneration())
        setState({ loading: false, error: "", parts: parts.items, stocks });
    })().catch((e) => {
      if (active && generation === getSessionGeneration())
        setState({
          loading: false,
          error: errorText(e),
          parts: [],
          stocks: {},
        });
    });
    return () => {
      active = false;
    };
  }, [warehouseId, key]);
  if (state.loading)
    return <p role="status">Đang đối chiếu tồn kho và giá vốn…</p>;
  if (state.error) return <p role="alert">{state.error}</p>;
  return (
    <>
      <p>
        Giá vốn hiện tại dùng để tham khảo khi duyệt số lượng. Giá mua thực tế
        được ghi nhận khi nhập kho.
      </p>
      <div className="inventory-table-scroll">
        <table className="inventory-list-table">
          <thead>
            <tr>
              <th>Phụ tùng</th>
              <th>Khả dụng</th>
              <th>Tối thiểu</th>
              <th>Đề xuất</th>
              <th>Giá vốn / đơn vị</th>
              <th>Giá trị tham khảo</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((x) => {
              const stock = x.partId ? state.stocks[x.partId] : undefined,
                part = state.parts.find((p) => p.id === x.partId);
              return (
                <tr key={x.id}>
                  <td>
                    {x.snapshot.name}
                    <small>{x.snapshot.sku}</small>
                  </td>
                  <td>
                    {x.partId
                      ? (stock?.quantityAvailable ?? "0")
                      : "Chưa có mã"}
                  </td>
                  <td>{stock?.minQuantity ?? "Chưa cấu hình"}</td>
                  <td>{x.requested}</td>
                  <td>{costMoney(part?.costPrice)}</td>
                  <td>
                    {part?.costPrice != null
                      ? costMoney(Number(part.costPrice) * Number(x.requested))
                      : "Chưa đủ giá"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
