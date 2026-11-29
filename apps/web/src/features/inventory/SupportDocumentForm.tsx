import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { Page } from "../../types/domain";
import { useWorkspaceData } from "../workspace/workspace-data";
import { quantityText } from "../workspace/ui-values";
import { ReceiptPartPicker, type ReceiptPart } from "./ReceiptPartPicker";

type Draft = {
  id: string;
  part: ReceiptPart | null;
  quantity: string;
  lotNumber: string;
  serialNumber: string;
  expiresOn: string;
};
type Available = {
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  quantityAvailable: string;
};
const emptyLine = (part: ReceiptPart | null = null): Draft => ({
  id: crypto.randomUUID(),
  part,
  quantity: "",
  lotNumber: "",
  serialNumber: "",
  expiresOn: "",
});

function SupportLine({
  line,
  index,
  sourceId,
  disabled,
  removable,
  onChange,
  onRemove,
}: {
  line: Draft;
  index: number;
  sourceId: string;
  disabled: boolean;
  removable: boolean;
  onChange: (next: Draft) => void;
  onRemove: () => void;
}) {
  const available = useWorkspaceData<Page<Available>>(
    "inventory",
    line.part
      ? `/support-availability?partId=${line.part.id}&pageSize=100`
      : null,
  );
  const stock = available.data?.items.find((w) => w.warehouseId === sourceId);
  return (
    <fieldset className="inventory-support-line" disabled={disabled}>
      <div className="inventory-ops-heading">
        <strong>Dòng {index + 1}</strong>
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
      <ReceiptPartPicker
        selected={line.part}
        disabled={disabled}
        onSelect={(part) => onChange({ ...emptyLine(part), id: line.id })}
      />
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
              onChange={(e) =>
                onChange({ ...line, serialNumber: e.target.value })
              }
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
      </div>
      {sourceId && line.part && (
        <p
          className={
            available.error ||
            (!available.loading &&
              (!stock ||
                Number(stock.quantityAvailable) < Number(line.quantity || 0)))
              ? "inventory-warning"
              : "inventory-muted"
          }
        >
          {available.loading
            ? "Đang đọc tồn kho nguồn…"
            : available.error
              ? available.error
              : `Kho nguồn có thể cấp: ${quantityText(stock?.quantityAvailable ?? "0")} ${line.part.unit}. Số lượng theo lô được kiểm tra khi kho nguồn duyệt.`}
        </p>
      )}
    </fieldset>
  );
}

export function SupportDocumentForm({
  warehouseId,
  partRequestId,
  initialPart,
  busy,
  onSubmit,
  onCancel,
}: {
  warehouseId: string;
  partRequestId?: string;
  initialPart: ReceiptPart | null;
  busy: boolean;
  onSubmit: (body: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
}) {
  const [lines, setLines] = useState<Draft[]>(() => [emptyLine(initialPart)]);
  const [sourceId, setSourceId] = useState("");
  const [sourceName, setSourceName] = useState("");
  const [error, setError] = useState("");
  const firstPart = lines.find((l) => l.part)?.part;
  const sources = useWorkspaceData<Page<Available>>(
    "inventory",
    firstPart
      ? `/support-availability?partId=${firstPart.id}&pageSize=100`
      : null,
  );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    if (lines.some((l) => !l.part)) {
      setError("Chọn phụ tùng cho tất cả các dòng.");
      return;
    }
    if (
      lines.some(
        (l) =>
          !/^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/.test(
            l.quantity.trim().replace(",", "."),
          ) || Number(l.quantity.replace(",", ".")) <= 0,
      )
    ) {
      setError(
        "Số lượng từng dòng phải lớn hơn 0, tối đa hai chữ số thập phân.",
      );
      return;
    }
    const f = Object.fromEntries(new FormData(e.currentTarget));
    await onSubmit({
      sourceWarehouseId: sourceId,
      destinationWarehouseId: warehouseId,
      partRequestId: partRequestId || undefined,
      deliveryMode: f.deliveryMode,
      reason: String(f.reason).trim(),
      neededOn: f.neededOn || undefined,
      urgent: f.urgent === "on",
      lines: lines.map((l) => ({
        partId: l.part!.id,
        quantity: l.quantity.trim().replace(",", "."),
        lotNumber: l.lotNumber.trim() || undefined,
        serialNumber: l.serialNumber.trim() || undefined,
        expiresOn: l.expiresOn || undefined,
      })),
    });
  }
  return (
    <form className="inventory-support-create" onSubmit={(e) => void submit(e)}>
      <header>
        <h3>Phiếu hỗ trợ nhiều phụ tùng</h3>
        <p>
          Một kho nguồn, một kho nhận. Từng dòng được duyệt, xuất và đối soát
          theo số thực tế.
        </p>
      </header>
      <fieldset disabled={busy} className="inventory-ops-form">
        <label>
          Kho hỗ trợ
          <select
            required
            value={sourceId}
            onChange={(e) => {
              setSourceId(e.target.value);
              setSourceName(e.target.selectedOptions[0]?.textContent ?? "");
            }}
          >
            <option value="">
              {sources.loading
                ? "Đang tìm kho…"
                : "Chọn phụ tùng rồi chọn kho nguồn"}
            </option>
            {sourceId &&
              !sources.data?.items.some((w) => w.warehouseId === sourceId) && (
                <option value={sourceId}>{sourceName}</option>
              )}
            {sources.data?.items
              .filter((w) => w.warehouseId !== warehouseId)
              .map((w) => (
                <option key={w.warehouseId} value={w.warehouseId}>
                  {w.warehouseName} ({w.warehouseCode})
                </option>
              ))}
          </select>
        </label>
        <label>
          Cách nhận
          <select name="deliveryMode">
            <option value="WAREHOUSE">Chuyển về kho của tôi</option>
            {partRequestId && (
              <option value="TECHNICIAN">Giao trực tiếp KTV của lệnh</option>
            )}
          </select>
        </label>
        <label>
          Cần trước ngày
          <input name="neededOn" type="date" />
        </label>
        <label className="inventory-check">
          <input name="urgent" type="checkbox" /> Cần gấp cho khách
        </label>
        <label className="inventory-form-span">
          Lý do
          <textarea
            name="reason"
            required
            maxLength={2000}
            rows={2}
            placeholder="Nhu cầu của khách, phần đang thiếu và căn cứ liên quan…"
          />
        </label>
      </fieldset>
      {sources.error && (
        <p role="alert" className="m1-error">
          {sources.error}
        </p>
      )}
      <div className="inventory-support-lines">
        {lines.map((line, index) => (
          <SupportLine
            key={line.id}
            line={line}
            index={index}
            sourceId={sourceId}
            disabled={busy}
            removable={lines.length > 1}
            onChange={(next) =>
              setLines((rows) => rows.map((r) => (r.id === line.id ? next : r)))
            }
            onRemove={() =>
              setLines((rows) => rows.filter((r) => r.id !== line.id))
            }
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
        {lines.length}/100 dòng. Cùng phụ tùng ở các lô khác nhau có thể tách
        dòng. Phiếu chỉ được tạo khi tất cả dòng hợp lệ.
      </p>
      {error && (
        <p role="alert" className="m1-error">
          {error}
        </p>
      )}
      <div className="ws-actions">
        <button
          type="button"
          className="ws-button ws-button--secondary"
          disabled={busy}
          onClick={onCancel}
        >
          Hủy
        </button>
        <button className="ws-button" disabled={busy || !sourceId}>
          {busy ? "Đang gửi…" : `Gửi phiếu · ${lines.length} dòng`}
        </button>
      </div>
    </form>
  );
}
