import { useState } from "react";
import type { ReceiptLine } from "./warehouse-receipt-data";

const fields = ["shelf", "level", "bin"] as const;
const labels = { shelf: "Kệ", level: "Tầng", bin: "Ô" };
type Position = Pick<ReceiptLine, (typeof fields)[number]>;
export type Choice = Required<Position> & { sku: string };
const normalize = (v?: string) => v?.trim().toUpperCase() ?? "";
const key = (p: Position) => JSON.stringify(fields.map((f) => normalize(p[f])));
const complete = (p: Position) => fields.every((f) => normalize(p[f]));
const label = (p: Position) => fields.map((f) => p[f]).join(" / ");

function positionIssues(
  lines: ReceiptLine[],
  numbers: number[],
  choices: Choice[],
) {
  const issues = lines.map(() => "");
  const seen = new Map<string, number>();
  const occupied = new Map<string, Choice[]>();
  for (const choice of choices) {
    const slot = key(choice);
    occupied.set(slot, [...(occupied.get(slot) ?? []), choice]);
  }
  const traces = new Map<string, number>();
  lines.forEach((line, i) => {
    if (!complete(line)) {
      issues[i] = "Cần nhập đủ kệ, tầng và ô.";
      return;
    }
    const slot = key(line);
    const taken = occupied.get(slot)?.find((c) => c.sku !== line.sku);
    if (taken) {
      issues[i] =
        "Vị trí này đang có phụ tùng " + taken.sku + ". Chọn vị trí khác.";
      return;
    }
    const previous = seen.get(slot);
    if (
      previous !== undefined &&
      (!line.sku || lines[previous].sku !== line.sku)
    ) {
      issues[i] =
        "Trùng vị trí với phụ tùng khác ở dòng " + numbers[previous] + ".";
      issues[previous] =
        "Trùng vị trí với phụ tùng khác ở dòng " + numbers[i] + ".";
    } else seen.set(slot, i);
    if (!line.sku) return;
    const trace = JSON.stringify([
      slot,
      line.sku,
      line.lotNumber,
      line.serialNumber,
      line.expiresOn,
    ]);
    const same = traces.get(trace);
    if (same !== undefined) {
      issues[same] = "Trùng mã, lô và vị trí với dòng " + numbers[i] + ".";
      issues[i] =
        "Trùng mã, lô và vị trí với dòng " +
        numbers[same] +
        ". Gộp số lượng trong file hoặc chọn vị trí khác.";
    } else traces.set(trace, i);
  });
  return issues;
}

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
  const [draft, setDraft] = useState(lines);
  const [editable] = useState(() =>
    positionIssues(lines, numbers, choices).map(Boolean),
  );
  const issues = positionIssues(draft, numbers, choices);
  const options = (line: ReceiptLine) =>
    choices.filter((c) => c.sku === line.sku && complete(c));
  function update(i: number, p: Position) {
    setDraft(
      draft.map((l, j) =>
        j === i ? { ...l, shelf: p.shelf, level: p.level, bin: p.bin } : l,
      ),
    );
  }
  function suggest() {
    setDraft(
      draft.map((line) => {
        if (complete(line)) return line;
        const matches = options(line).filter((c) =>
          fields.every(
            (f) =>
              !normalize(line[f]) || normalize(line[f]) === normalize(c[f]),
          ),
        );
        if (matches.length !== 1) return line;
        const { shelf, level, bin } = matches[0];
        return { ...line, shelf, level, bin };
      }),
    );
  }
  function apply() {
    if (issues.some(Boolean)) return;
    onApply(
      draft.map((l) => ({
        ...l,
        shelf: l.shelf!.trim(),
        level: l.level!.trim(),
        bin: l.bin!.trim(),
      })),
    );
  }
  return (
    <section className="receipt-positions">
      <h3>Bổ sung vị trí lưu kho</h3>
      <p>
        Mỗi vị trí chỉ chứa một mã phụ tùng. Có thể nhập thêm cùng mã vào vị trí
        cũ.
      </p>
      <button
        type="button"
        className="ws-button ws-button--secondary"
        onClick={suggest}
      >
        Tự động gợi ý vị trí
      </button>
      {draft.map((line, i) => {
        if (!editable[i]) return null;
        const list = options(line);
        const row = "dòng " + numbers[i];
        return (
          <div className="receipt-position-row" key={i}>
            <strong>
              Dòng {numbers[i]} · {line.sku || line.name} · SL {line.quantity}
            </strong>
            <div className="receipt-position-inputs">
              <label className="ws-label">
                Vị trí của mã này
                <select
                  aria-label={"Vị trí đã có " + row}
                  value={
                    list.some((c) => key(c) === key(line)) ? key(line) : ""
                  }
                  disabled={!list.length}
                  onChange={(e) =>
                    update(i, list.find((c) => key(c) === e.target.value) ?? {})
                  }
                >
                  <option value="">Nhập vị trí mới</option>
                  {list.map((c) => (
                    <option key={key(c)} value={key(c)}>
                      {label(c)}
                    </option>
                  ))}
                </select>
              </label>
              {fields.map((f) => (
                <label className="ws-label" key={f}>
                  {labels[f]} *
                  <input
                    required
                    maxLength={50}
                    aria-label={labels[f] + " * " + row}
                    value={line[f] ?? ""}
                    onChange={(e) =>
                      update(i, { ...line, [f]: e.target.value })
                    }
                  />
                </label>
              ))}
            </div>
            {issues[i] && (
              <p role="alert" className="m1-error">
                {issues[i]}
              </p>
            )}
          </div>
        );
      })}
      <div className="ws-actions">
        <button
          className="ws-button ws-button--secondary"
          type="button"
          onClick={back}
        >
          Quay lại
        </button>
        <button
          className="ws-button"
          type="button"
          disabled={issues.some(Boolean)}
          onClick={apply}
        >
          Lưu vị trí và kiểm tra
        </button>
      </div>
    </section>
  );
}

ReceiptPositions.positionIssues = positionIssues;
