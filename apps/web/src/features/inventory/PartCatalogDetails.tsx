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
  const [modelSearch, setModelSearch] = useState("");
  const [revision, setRevision] = useState(0);
  const models = useWorkspaceData<Page<Model>>(
    "assetM2",
    "/equipment-models?pageSize=100",
    revision,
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
            <section
              className="inventory-model-picker inventory-form-span"
              aria-label="Model đã xác nhận tương thích"
            >
              <header>
                <strong>Thiết bị đã xác nhận tương thích</strong>
                <span>{compatible.length} model đã chọn</span>
              </header>
              <label>
                Tìm trong danh sách model
                <input
                  type="search"
                  value={modelSearch}
                  onChange={(e) => setModelSearch(e.target.value)}
                  placeholder="Mã hoặc tên model thiết bị…"
                />
              </label>
              <DataState {...models} retry={() => setRevision((v) => v + 1)}>
                <div className="inventory-model-options">
                  {models.data?.items
                    .filter((m) =>
                      `${m.modelCode} ${m.name}`
                        .toLocaleLowerCase("vi")
                        .includes(modelSearch.toLocaleLowerCase("vi")),
                    )
                    .map((m) => (
                      <label className="inventory-model-option" key={m.id}>
                        <input
                          type="checkbox"
                          checked={compatible.includes(m.id)}
                          onChange={(e) =>
                            setCompatible((current) =>
                              e.target.checked
                                ? [...current, m.id]
                                : current.filter((id) => id !== m.id),
                            )
                          }
                        />
                        <span>
                          <strong>{m.modelCode}</strong>
                          <small>{m.name}</small>
                        </span>
                      </label>
                    ))}
                </div>
                {models.data &&
                  !models.data.items.some((m) =>
                    `${m.modelCode} ${m.name}`
                      .toLocaleLowerCase("vi")
                      .includes(modelSearch.toLocaleLowerCase("vi")),
                  ) && (
                    <p>Không tìm thấy model phù hợp. Thử mã hoặc tên khác.</p>
                  )}
              </DataState>
              <small>
                Tích chọn từng model đã kiểm tra tương thích với phụ tùng này.
              </small>
            </section>
            <button className="ws-button">Lưu thông tin</button>
          </fieldset>
        </form>
      ) : (
        <>
          <dl className="inventory-catalog-facts">
            {[
              ["Nhóm phụ tùng", part.groupName],
              ["Hãng sản xuất", part.manufacturer],
              ["Mã của hãng", part.manufacturerCode],
              ["Thông số", part.specifications],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value || "Chưa bổ sung"}</dd>
              </div>
            ))}
          </dl>
          <DataState {...models} retry={() => setRevision((v) => v + 1)}>
            <ul className="inventory-model-chips">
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
