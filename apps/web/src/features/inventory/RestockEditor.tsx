import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { InventoryDialog } from "./InventoryDialog";
import { SupportLine, type Draft } from "./SupportDocumentForm";
import { useStockModelOptions } from "./stock-model-options";
import type { Picked, Part } from "./RestockPanel";

import { CompatibleModels, PartGroupField } from "./RestockPartFields";

const empty = (): Part => ({
  name: "",
  unit: "cái",
  trackingMode: "NONE",
  trackExpiry: false,
});
const fields = [
  ["name", "Tên phụ tùng"],
  ["unit", "Đơn vị"],
  ["groupName", "Nhóm phụ tùng"],
  ["manufacturer", "Hãng sản xuất"],
  ["manufacturerCode", "Mã linh kiện của nhà sản xuất"],
  ["specifications", "Thông số kỹ thuật"],
  ["description", "Ghi chú"],
] as const;

function catalogLine(item?: Picked): Draft {
  const p = item?.part;
  return {
    id: crypto.randomUUID(),
    filterOpen: false,
    brand: "",
    category: "",
    equipmentModelId: "",
    urgent: false,
    lotNumber: "",
    serialNumber: "",
    expiresOn: "",
    part:
      item?.partId && p
        ? {
            ...p,
            id: item.partId,
            sku: p.sku ?? "",
            allowFractional: p.allowFractional ?? false,
          }
        : null,
    quantity: item?.quantity ?? "",
  };
}
export function RestockEditor({
  initial,
  groups,
  busy,
  error,
  title,
  warehouse,
  reason,
  needed,
  setReason,
  setNeeded,
  save,
  close,
}: {
  initial: Picked[];
  groups: string[];
  busy: boolean;
  error: string;
  title: string;
  warehouse: string;
  reason: string;
  needed: string;
  setReason: (value: string) => void;
  setNeeded: (value: string) => void;
  save: (data: object) => void;
  close: () => void;
}) {
  const [lines, setLines] = useState(() =>
    initial.length
      ? initial.filter((l) => l.partId).map(catalogLine)
      : [catalogLine()],
  );
  const [items, setItems] = useState(() => initial.filter((l) => !l.partId));
  const [fresh, setFresh] = useState<Part>();
  const [editIndex, setEditIndex] = useState(-1);
  const models = useStockModelOptions(
    !!fresh || lines.some((l) => l.filterOpen || l.equipmentModelId),
    0,
  );
  const count = lines.length + items.length;
  const valid =
    reason.trim() &&
    count > 0 &&
    count <= 100 &&
    !fresh &&
    lines.every((l) => l.part && Number(l.quantity.replace(",", ".")) > 0) &&
    items.every((l) => Number(l.quantity) > 0);
  function closePart() {
    setFresh(undefined);
    setEditIndex(-1);
  }
  function add(part: Part) {
    if (editIndex >= 0)
      setItems(items.map((l, i) => (i === editIndex ? { ...l, part } : l)));
    else {
      setItems([...items, { part, quantity: "1" }]);
      setLines(lines.filter((l) => l.part || l.quantity));
    }
    closePart();
  }
  return (
    <>
      <InventoryDialog
        wide
        title={title}
        context={warehouse}
        busy={busy}
        onClose={close}
      >
        <form
          className="inventory-dialog-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (busy || !valid) return;
            save({
              lines: [
                ...lines.map((l) => ({
                  partId: l.part!.id,
                  quantity: l.quantity.replace(",", "."),
                })),
                ...items.map(({ part, quantity }) => ({ part, quantity })),
              ],
            });
          }}
        >
          <div className="inventory-dialog-body inventory-dialog-content inventory-support-create">
            <div className="inventory-ops-form">
              <label>
                Lý do đề xuất
                <input
                  required
                  disabled={busy}
                  maxLength={1000}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <label>
                Ngày cần hàng
                <input
                  disabled={busy}
                  type="date"
                  value={needed}
                  onChange={(e) => setNeeded(e.target.value)}
                />
              </label>
            </div>
            <div className="inventory-support-lines">
              {lines.map((line, index) => (
                <SupportLine
                  key={line.id}
                  restock
                  line={line}
                  lines={lines}
                  index={index}
                  catalog={models}
                  disabled={busy}
                  removable={count > 1 || !!line.part}
                  onChange={(next) =>
                    setLines(lines.map((l) => (l === line ? next : l)))
                  }
                  onRemove={() => setLines(lines.filter((l) => l !== line))}
                />
              ))}
              {items.map((l, i) => (
                <div className="inventory-support-line" key={i}>
                  <div className="inventory-ops-heading">
                    <strong>{l.part.name} · Phụ tùng mới</strong>
                    <div className="ws-actions">
                      <button
                        type="button"
                        className="ws-button ws-button--secondary"
                        disabled={busy}
                        onClick={() => {
                          setFresh(l.part);
                          setEditIndex(i);
                        }}
                      >
                        Sửa
                      </button>
                      <button
                        type="button"
                        className="ws-button ws-button--secondary"
                        disabled={busy}
                        onClick={() => setItems(items.filter((x) => x !== l))}
                      >
                        <Trash2 size={14} /> Xóa dòng
                      </button>
                    </div>
                  </div>
                  <label className="ws-label">
                    Số lượng cần ({l.part.unit})
                    <input
                      required
                      type="number"
                      min="0.01"
                      step="0.01"
                      disabled={busy}
                      value={l.quantity}
                      onChange={(e) =>
                        setItems(
                          items.map((x) =>
                            x === l ? { ...x, quantity: e.target.value } : x,
                          ),
                        )
                      }
                    />
                  </label>
                </div>
              ))}
            </div>
            {models.error && !fresh && (
              <p role="alert" className="m1-error">
                Chưa tải được danh sách model.
              </p>
            )}
            <div className="ws-actions">
              <button
                type="button"
                className="ws-button ws-button--secondary"
                disabled={busy || count >= 100}
                onClick={() => setLines([...lines, catalogLine()])}
              >
                <Plus size={15} /> Thêm phụ tùng
              </button>
              <button
                type="button"
                className="ws-button ws-button--secondary"
                disabled={busy || count >= 100}
                onClick={() => setFresh(empty())}
              >
                Khai báo phụ tùng mới
              </button>
            </div>
            <p className="inventory-muted">
              {count}/100 dòng. Mỗi mã phụ tùng chỉ được chọn một lần.
            </p>
          </div>
          {error && (
            <div className="inventory-dialog-bottom">
              <p role="alert" className="m1-error">
                {error}
              </p>
            </div>
          )}
          <div className="ws-actions inventory-dialog-footer">
            <button
              type="button"
              disabled={busy}
              className="ws-button ws-button--secondary"
              onClick={close}
            >
              Hủy
            </button>
            <button
              type="submit"
              className="ws-button"
              disabled={busy || !valid}
            >
              {busy ? "Đang lưu…" : "Lưu nháp"}
            </button>
          </div>
        </form>
      </InventoryDialog>
      {fresh && (
        <InventoryDialog
          wide
          title={
            editIndex < 0
              ? "Khai báo phụ tùng mới"
              : "Sửa thông tin phụ tùng mới"
          }
          context="Mã phụ tùng được tạo khi quản trị viên duyệt phiếu."
          busy={busy}
          onClose={closePart}
        >
          <form
            className="inventory-dialog-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!busy && fresh.name.trim() && fresh.unit.trim()) add(fresh);
            }}
          >
            <div className="inventory-dialog-body inventory-dialog-content inventory-support-create">
              <div className="inventory-ops-form restock-new-fields">
                {fields.map(([key, label]) =>
                  key === "groupName" ? (
                    <PartGroupField
                      key={key}
                      value={fresh.groupName ?? ""}
                      groups={[
                        ...groups,
                        ...items.flatMap((l) =>
                          l.part.groupName ? [l.part.groupName] : [],
                        ),
                      ]}
                      onChange={(groupName) =>
                        setFresh({ ...fresh, groupName })
                      }
                    />
                  ) : (
                    <label key={key}>
                      {label}
                      <input
                        required={key === "name" || key === "unit"}
                        value={fresh[key] ?? ""}
                        onChange={(e) =>
                          setFresh({ ...fresh, [key]: e.target.value })
                        }
                      />
                      {key === "manufacturerCode" && (
                        <small>
                          Ví dụ DA29-00020B trên bao bì. Có thể để trống.
                        </small>
                      )}
                    </label>
                  ),
                )}
                <label className="inventory-check">
                  <input
                    type="checkbox"
                    checked={!!fresh.allowFractional}
                    onChange={(e) =>
                      setFresh({ ...fresh, allowFractional: e.target.checked })
                    }
                  />{" "}
                  Cho phép số lượng lẻ
                </label>
                <CompatibleModels
                  catalog={models}
                  selected={fresh.compatibleModels ?? []}
                  onChange={(compatibleModels) =>
                    setFresh({ ...fresh, compatibleModels })
                  }
                />
              </div>
            </div>
            <div className="ws-actions inventory-dialog-footer">
              <button
                type="button"
                className="ws-button ws-button--secondary"
                disabled={busy}
                onClick={closePart}
              >
                Hủy
              </button>
              <button
                type="submit"
                className="ws-button"
                disabled={busy || !fresh.name.trim() || !fresh.unit.trim()}
              >
                {editIndex < 0 ? "Thêm vào phiếu" : "Lưu thay đổi"}
              </button>
            </div>
          </form>
        </InventoryDialog>
      )}
    </>
  );
}
