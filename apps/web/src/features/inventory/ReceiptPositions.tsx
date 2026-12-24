import { useState } from "react";
import type { ReceiptLine } from "./warehouse-receipt-data";

type Position = { shelf: string; level: string; bin: string };
export type Choice = Position & { sku: string };
const blank = { shelf: "", level: "", bin: "" };
const label = (p: Position) =>
  [p.shelf, p.level, p.bin].filter(Boolean).join(" / ");
const valid = (p: Position) => !!p.shelf.trim() && !!p.level.trim();
const position = ({ shelf, level, bin }: Position) => ({ shelf, level, bin });

export function ReceiptPositions({
  lines,
  numbers,
  choices,
  onApply,
  back,
}: {
  lines: ReceiptLine[];
  numbers: number[];
  choices: Choice[];
  onApply: (lines: ReceiptLine[]) => void;
  back: () => void;
}) {
  const [rows, setRows] = useState(() =>
    lines.flatMap((l, index) =>
      l.shelf && l.level
        ? []
        : [
            {
              index,
              selected: true,
              shelf: l.shelf ?? "",
              level: l.level ?? "",
              bin: l.bin ?? "",
            },
          ],
    ),
  );
  const [batch, setBatch] = useState(blank);
  const [error, setError] = useState("");
  const options = [
    ...new Map(choices.map((p) => [JSON.stringify(position(p)), p])).values(),
  ];
  const missing = rows.filter((p) => !valid(p)).length;
  function inputs(p: Position, update: (next: Position) => void, key: string) {
    return (
      <div className="restock-fields">
        <select
          aria-label={"Vị trí đã có " + key}
          value=""
          onChange={(e) => {
            if (e.target.value)
              update(position(options[Number(e.target.value)]));
          }}
        >
          <option value="">Chọn hoặc nhập mới</option>
          {options.map((o, i) => (
            <option key={i} value={i}>
              {label(o)}
            </option>
          ))}
        </select>
        {(["shelf", "level", "bin"] as const).map((field, i) => {
          const name = ["Kệ *", "Tầng *", "Ô"][i];
          return (
            <input
              key={field}
              maxLength={50}
              aria-label={name + " " + key}
              placeholder={name}
              value={p[field]}
              onChange={(e) =>
                update({ ...position(p), [field]: e.target.value })
              }
            />
          );
        })}
      </div>
    );
  }
  function apply() {
    const output = lines.map((l) => ({ ...l }));
    for (const r of rows)
      output[r.index] = {
        ...output[r.index],
        shelf: r.shelf.trim(),
        level: r.level.trim(),
        bin: r.bin.trim() || undefined,
      };
    const keys = new Set<string>();
    for (const l of output) {
      if (!l.sku) continue;
      const key = JSON.stringify([
        l.sku,
        l.lotNumber,
        l.serialNumber,
        l.expiresOn,
        l.shelf,
        l.level,
        l.bin,
      ]);
      if (keys.has(key)) {
        setError(
          "Trùng mã, lô và vị trí của " +
            l.sku +
            ". Chọn vị trí khác hoặc gộp dòng trong Excel.",
        );
        return;
      }
      keys.add(key);
    }
    onApply(output);
  }
  return (
    <section className="restock-panel" aria-label="Bổ sung vị trí lưu kho">
      <h3>Bổ sung vị trí lưu kho</h3>
      <p>
        Còn {missing} / {rows.length} dòng thiếu kệ hoặc tầng. Ô có thể để
        trống.
      </p>
      <div className="restock-tools">
        <label>
          <input
            type="checkbox"
            checked={rows.every((r) => r.selected)}
            onChange={(e) =>
              setRows(rows.map((r) => ({ ...r, selected: e.target.checked })))
            }
          />{" "}
          Chọn tất cả
        </label>
        {inputs(batch, setBatch, "hàng loạt")}
        <button
          type="button"
          className="ws-button ws-button--secondary"
          disabled={!valid(batch) || !rows.some((r) => r.selected)}
          onClick={() =>
            setRows(rows.map((r) => (r.selected ? { ...r, ...batch } : r)))
          }
        >
          Gán cho {rows.filter((r) => r.selected).length} dòng
        </button>
        <button
          type="button"
          className="ws-button ws-button--secondary"
          onClick={() =>
            setRows(
              rows.map((r) => {
                const matches = choices.filter(
                  (c) =>
                    c.sku === lines[r.index].sku &&
                    (!r.shelf || r.shelf === c.shelf) &&
                    (!r.level || r.level === c.level) &&
                    (!r.bin || r.bin === c.bin),
                );
                return r.selected && !valid(r) && matches.length === 1
                  ? { ...r, ...position(matches[0]) }
                  : r;
              }),
            )
          }
        >
          Gợi ý theo mã có một vị trí
        </button>
      </div>
      {rows.map((r) => (
        <div className="restock-row" key={r.index}>
          <label>
            <input
              type="checkbox"
              checked={r.selected}
              onChange={() =>
                setRows(
                  rows.map((x) =>
                    x === r ? { ...x, selected: !x.selected } : x,
                  ),
                )
              }
            />
            Dòng {numbers[r.index]} ·{" "}
            {lines[r.index].sku || lines[r.index].name} · SL{" "}
            {lines[r.index].quantity}
          </label>
          {inputs(
            r,
            (p) => setRows(rows.map((x) => (x === r ? { ...x, ...p } : x))),
            "dòng " + numbers[r.index],
          )}
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
      <div className="restock-tools">
        <button
          className="ws-button ws-button--secondary"
          type="button"
          onClick={back}
        >
          Quay lại
        </button>
        <button
          type="button"
          className="ws-button"
          disabled={missing > 0}
          onClick={apply}
        >
          Lưu vị trí và kiểm tra
        </button>
      </div>
    </section>
  );
}
