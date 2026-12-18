import { useId, useState, type FormEvent } from "react";
import { ListFilter, Plus, Trash2 } from "lucide-react";
import { useWorkspaceData } from "../workspace/workspace-data";
import { ReceiptPartPicker, type ReceiptPart } from "./ReceiptPartPicker";

import { useStockModelOptions, type StockModelOption } from "./stock-model-options";

const brandOf = (model: StockModelOption) => model.manufacturerName || model.manufacturer;
const typeOf = (model: StockModelOption) => model.categoryName || model.category || "";
const options = (values: string[]) =>
  [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, "vi"));

export type Draft = {
  filterOpen: boolean;
  brand: string;
  category: string;
  equipmentModelId: string;
  urgent: boolean;
  id: string;
  part: ReceiptPart | null;
  quantity: string;
  lotNumber: string;
  serialNumber: string;
  expiresOn: string;
};
const emptyLine = (part: ReceiptPart | null = null): Draft => ({
  id: crypto.randomUUID(),
  filterOpen: false,
  brand: "",
  category: "",
  equipmentModelId: "",
  urgent: false,
  part,
  quantity: "",
  lotNumber: "",
  serialNumber: "",
  expiresOn: "",
});

export function SupportLine({
  restock = false,
  line,
  lines,
  catalog,
  index,
  disabled,
  removable,
  onChange,
  onRemove,
}: {
  restock?: boolean;
  line: Draft;
  lines: Draft[];
  catalog: ReturnType<typeof useStockModelOptions>;
  index: number;
  disabled: boolean;
  removable: boolean;
  onChange: (next: Draft) => void;
  onRemove: () => void;
}) {
  const filterId = useId();
  const [duplicate, setDuplicate] = useState("");
  const existing = lines.findIndex((row) => row.id !== line.id && row.part?.id === duplicate);
  const models = catalog.items.filter((m) => m.status === "ACTIVE");
  const activeModel = models.find((m) => m.id === line.equipmentModelId);
  const byBrand = models.filter((m) => !line.brand || brandOf(m) === line.brand);
  const matches = byBrand.filter((m) => !line.category || typeOf(m) === line.category);
  return (
    <fieldset className="inventory-support-line" disabled={disabled}>
      <div className="inventory-ops-heading">
        <strong>Dòng {index + 1}</strong>
        <div className="support-filter-actions">
          <button
            type="button"
            className="ws-button ws-button--secondary"
            aria-expanded={line.filterOpen}
            aria-controls={filterId}
            onClick={() => onChange({ ...line, filterOpen: !line.filterOpen })}
          >
            <ListFilter size={15} aria-hidden="true" /> Lọc theo model
          </button>
          {activeModel && (
            <span>
              {activeModel.modelCode} · {activeModel.name}
            </span>
          )}
          {(line.brand || line.category || line.equipmentModelId) && (
            <button
              type="button"
              className="ws-button ws-button--secondary"
              onClick={() => onChange({ ...line, brand: "", category: "", equipmentModelId: "" })}
            >
              Xóa lọc
            </button>
          )}
        </div>
        <button
          type="button"
          className="ws-button ws-button--secondary"
          aria-label={`Xóa dòng ${index + 1}`}
          disabled={!removable}
          onClick={onRemove}
        >
          <Trash2 size={14} /> Xóa dòng
        </button>
      </div>
      <div id={filterId} hidden={!line.filterOpen} className="inventory-ops-form support-model-fields">
        <label>
          Hãng sản xuất
          <select
            disabled={!models.length}
            value={line.brand}
            onChange={(e) => onChange({ ...line, brand: e.target.value, category: "", equipmentModelId: "" })}
          >
            <option value="">Tất cả hãng</option>
            {options(models.map(brandOf)).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          Loại thiết bị
          <select
            disabled={!byBrand.length}
            value={line.category}
            onChange={(e) => onChange({ ...line, category: e.target.value, equipmentModelId: "" })}
          >
            <option value="">Tất cả loại</option>
            {options(byBrand.map(typeOf)).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          Model thiết bị
          <select
            disabled={!matches.length}
            value={line.equipmentModelId}
            onChange={(e) => {
              const model = matches.find((m) => m.id === e.target.value);
              onChange({
                ...(model && line.part && !line.part.compatibleModels?.includes(model.id)
                  ? { ...emptyLine(), id: line.id, urgent: line.urgent, filterOpen: true }
                  : line),
                equipmentModelId: e.target.value,
                brand: model ? brandOf(model) : line.brand,
                category: model ? typeOf(model) : line.category,
              });
            }}
          >
            <option value="">
              {catalog.loading
                ? "Đang tải model…"
                : matches.length
                  ? "Tất cả model"
                  : "Không có model tương thích"}
            </option>
            {matches.map((m) => (
              <option key={m.id} value={m.id}>
                {m.modelCode} · {m.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="support-line-entry">
        <div className="support-line-picker">
          <ReceiptPartPicker
            key={line.equipmentModelId}
            modelId={line.equipmentModelId}
            selected={line.part}
            disabled={disabled}
            onSelect={(part) => {
              if (part && lines.some((row) => row.id !== line.id && row.part?.id === part.id)) {
                setDuplicate(part.id);
                return;
              }
              setDuplicate("");
              onChange({
                ...line,
                part,
                quantity: "",
                lotNumber: "",
                serialNumber: "",
                expiresOn: "",
              });
            }}
          />
          {existing >= 0 && (
            <p role="alert" className="m1-error">
              {lines[existing].part?.name} đã có ở dòng {existing + 1}. Mỗi mã phụ tùng chỉ được chọn một lần.
            </p>
          )}
        </div>
        <div className="inventory-ops-form">
          <label>
            Số lượng cần {line.part?.unit && `(${line.part.unit})`}
            <input
              required
              inputMode="decimal"
              value={line.quantity}
              onChange={(e) => onChange({ ...line, quantity: e.target.value })}
            />
          </label>
          {!restock && <>
          <label className="inventory-check">
            <input
              type="checkbox"
              checked={line.urgent}
              onChange={(e) => onChange({ ...line, urgent: e.target.checked })}
            />{" "}
            Cần gấp cho khách
          </label>
          {line.part?.trackingMode === "LOT" && (
            <label>
              Mã lô
              <input
                required
                maxLength={100}
                value={line.lotNumber}
                onChange={(e) => onChange({ ...line, lotNumber: e.target.value })}
              />
            </label>
          )}
          {line.part?.trackingMode === "SERIAL" && (
            <label>
              Serial
              <input
                required
                maxLength={100}
                value={line.serialNumber}
                onChange={(e) => onChange({ ...line, serialNumber: e.target.value })}
              />
            </label>
          )}
          {line.part?.trackExpiry && (
            <label>
              Hạn dùng
              <input
                required
                type="date"
                value={line.expiresOn}
                onChange={(e) => onChange({ ...line, expiresOn: e.target.value })}
              />
            </label>
          )}
          </>}
        </div>
      </div>
    </fieldset>
  );
}

export function SupportDocumentForm({
  warehouseId,
  partRequestId,
  initialPart,
  busy,
  pending,
  submitError,
  onSubmit,
  onCancel,
}: {
  warehouseId: string;
  partRequestId?: string;
  initialPart: ReceiptPart | null;
  busy: boolean;
  pending: boolean;
  submitError: string;
  onSubmit: (body: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
}) {
  const [lines, setLines] = useState<Draft[]>(() => [emptyLine(initialPart)]);
  const catalog = useStockModelOptions(
    lines.some((l) => l.filterOpen || l.equipmentModelId),
    0,
  );
  const [sourceId, setSourceId] = useState("");
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const sources = useWorkspaceData<{ id: string; name: string; code: string }[]>(
    "inventory",
    "/support-warehouses",
    revision,
  );
  const warehouses = sources.data?.filter((w) => w.id !== warehouseId) ?? [];
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || pending) return;
    setError("");
    if (lines.some((l) => !l.part)) {
      setError("Chọn phụ tùng cho tất cả các dòng.");
      return;
    }
    if (
      lines.some(
        (l) =>
          !/^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/.test(l.quantity.trim().replace(",", ".")) ||
          Number(l.quantity.replace(",", ".")) <= 0,
      )
    ) {
      setError("Số lượng từng dòng phải lớn hơn 0, tối đa hai chữ số thập phân.");
      return;
    }
    const seen = new Map<string, number>();
    for (const [index, line] of lines.entries()) {
      const key = line.part!.id;
      const first = seen.get(key);
      if (first !== undefined) {
        setError(`Dòng ${index + 1} trùng phụ tùng với dòng ${first + 1}. Mỗi mã phụ tùng chỉ được chọn một lần.`);
        return;
      }
      seen.set(key, index);
    }
    const f = Object.fromEntries(new FormData(e.currentTarget));
    await onSubmit({
      sourceWarehouseId: sourceId,
      destinationWarehouseId: warehouseId,
      partRequestId: partRequestId || undefined,
      deliveryMode: "WAREHOUSE",
      reason: String(f.reason).trim(),
      neededOn: f.neededOn || undefined,
      lines: lines.map((l) => ({
        partId: l.part!.id,
        equipmentModelId: l.equipmentModelId || undefined,
        urgent: l.urgent,
        quantity: l.quantity.trim().replace(",", "."),
        lotNumber: l.lotNumber.trim() || undefined,
        serialNumber: l.serialNumber.trim() || undefined,
        expiresOn: l.expiresOn || undefined,
      })),
    });
  }
  return (
    <form className="inventory-dialog-form" onSubmit={(e) => void submit(e)}>
      <div className="inventory-dialog-body inventory-dialog-content inventory-support-create">
        <fieldset disabled={busy} className="inventory-ops-form">
          <label>
            Kho hỗ trợ
            <select
              required
              value={sourceId}
              disabled={!warehouses.length}
              onChange={(e) => setSourceId(e.target.value)}
            >
              <option value="">
                {sources.loading
                  ? "Đang tải danh sách kho…"
                  : sources.error
                    ? "Chưa tải được danh sách kho"
                    : warehouses.length
                      ? "Chọn kho hỗ trợ"
                      : "Không có kho khác đang hoạt động"}
              </option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.code})
                </option>
              ))}
            </select>
          </label>
          <label>
            Cần trước ngày
            <input name="neededOn" type="date" />
          </label>
          <label className="inventory-form-span">
            Lý do
            <textarea name="reason" required maxLength={2000} rows={2} />
            <small>Ví dụ: Cần thêm 2 lõi lọc để hoàn tất lịch sửa chữa ngày mai.</small>
          </label>
        </fieldset>
        {sources.error && (
          <p role="alert" className="m1-error">
            {sources.error}{" "}
            <button
              type="button"
              className="ws-button ws-button--secondary"
              onClick={() => setRevision((v) => v + 1)}
            >
              Thử lại
            </button>
          </p>
        )}
        {catalog.error && lines.some((l) => l.filterOpen) && (
          <p role="alert" className="m1-error">
            Không tải được danh sách model. Đóng và mở lại phiếu để thử lại.
          </p>
        )}
        <div className="inventory-support-lines">
          {lines.map((line, index) => (
            <SupportLine
              key={line.id}
              line={line}
              lines={lines}
              catalog={catalog}
              index={index}
              disabled={busy}
              removable={lines.length > 1}
              onChange={(next) => setLines((rows) => rows.map((r) => (r.id === line.id ? next : r)))}
              onRemove={() => setLines((rows) => rows.filter((r) => r.id !== line.id))}
            />
          ))}
        </div>
        <button
          type="button"
          className="ws-button ws-button--secondary"
          disabled={busy || lines.length >= 100}
          onClick={() => setLines((rows) => [...rows, emptyLine()])}
        >
          <Plus size={15} /> Thêm phụ tùng
        </button>
        <p className="inventory-muted">
          {lines.length}/100 dòng. Mỗi mã phụ tùng chỉ được chọn một lần. Phiếu chỉ được tạo khi tất cả dòng hợp
          lệ.
        </p>
        {error && (
          <p role="alert" className="m1-error">
            {error}
          </p>
        )}
      </div>
      <div className="inventory-dialog-bottom">
        {submitError && (
          <p role="alert" className="m1-error">
            {submitError}
          </p>
        )}
        {pending && <p role="alert">Đóng cửa sổ để gửi lại đúng giao dịch.</p>}
      </div>
      <div className="ws-actions inventory-dialog-footer">
        <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={onCancel}>
          Hủy
        </button>
        <button className="ws-button" disabled={busy || pending || !sourceId}>
          {busy ? "Đang gửi…" : `Gửi phiếu · ${lines.length} dòng`}
        </button>
      </div>
    </form>
  );
}
