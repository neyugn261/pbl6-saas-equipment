import { useState, type FormEvent } from "react";
import { api } from "../../api/client";
import type { Page } from "../../types/domain";
import { useWorkspaceData } from "../workspace/workspace-data";
import { DataState } from "../workspace/WorkspaceUI";
type PartDetails = {
  id: string;
  groupName?: string;
  manufacturer?: string;
  manufacturerCode?: string;
  specifications?: string;
  compatibleModels?: string[];
};
type Model = {
  id: string;
  name: string;
  modelCode: string;
  manufacturer?: string;
  category?: string;
};
export function PartCatalogDetails({
  part,
  canManage,
  onSaved,
}: {
  part: PartDetails;
  canManage: boolean;
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [compatible, setCompatible] = useState(part.compatibleModels ?? []);
  const models = useWorkspaceData<Page<Model>>(
    "assetM2",
    "/equipment-models?pageSize=100",
  );
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError("");
    try {
      await api.inventory(`/parts/${part.id}`, {
        method: "PATCH",
        body: {
          groupName: f.groupName,
          manufacturer: f.manufacturer,
          manufacturerCode: f.manufacturerCode,
          specifications: f.specifications,
          compatibleModels: compatible,
        },
      });
      setEditing(false);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể lưu.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="m1-card inventory-ops-card">
      <div className="inventory-ops-heading">
        <h2>Nhận diện & thiết bị tương thích</h2>
        {canManage && (
          <button
            className="ws-button ws-button--secondary"
            type="button"
            onClick={() => setEditing((v) => !v)}
          >
            {editing ? "Đóng chỉnh sửa" : "Bổ sung danh mục"}
          </button>
        )}
      </div>
      {editing ? (
        <form onSubmit={(e) => void save(e)}>
          <fieldset className="inventory-ops-form" disabled={busy}>
            <label>
              Nhóm phụ tùng
              <input
                name="groupName"
                maxLength={100}
                defaultValue={part.groupName ?? ""}
              />
            </label>
            <label>
              Hãng sản xuất phụ tùng
              <input
                name="manufacturer"
                maxLength={150}
                defaultValue={part.manufacturer ?? ""}
              />
            </label>
            <label>
              Mã linh kiện của hãng
              <input
                name="manufacturerCode"
                maxLength={100}
                defaultValue={part.manufacturerCode ?? ""}
              />
            </label>
            <label>
              Thông số phân biệt
              <input
                name="specifications"
                maxLength={4000}
                defaultValue={part.specifications ?? ""}
              />
            </label>
            <label>
              Model đã xác nhận tương thích
              <select
                multiple
                value={compatible}
                onChange={(e) =>
                  setCompatible(
                    Array.from(e.target.selectedOptions, (o) => o.value),
                  )
                }
              >
                {models.data?.items.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.modelCode} · {m.name}
                  </option>
                ))}
              </select>
              <small>
                Chỉ chọn các model đã xác minh. Giữ Ctrl/⌘ để chọn nhiều.
              </small>
            </label>
            <button className="ws-button">Lưu thông tin</button>
          </fieldset>
        </form>
      ) : (
        <>
          <p>
            {[
              part.groupName,
              part.manufacturer,
              part.manufacturerCode,
              part.specifications,
            ]
              .filter(Boolean)
              .join(" · ") || "Chưa bổ sung thông tin phân biệt."}
          </p>
          <DataState
            {...models}
            retry={() => setError("Tải lại trang để đọc danh mục model.")}
          >
            <ul>
              {part.compatibleModels?.map((id) => (
                <li key={id}>
                  {models.data?.items.find((m) => m.id === id)?.name ??
                    "Model đã xác nhận (chưa tải tên)"}
                </li>
              ))}
            </ul>
          </DataState>
          {!part.compatibleModels?.length && (
            <p>
              Chưa xác minh thiết bị tương thích. Không sử dụng thông tin trống
              làm căn cứ lắp đặt.
            </p>
          )}
        </>
      )}
      {error && (
        <p className="m1-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
