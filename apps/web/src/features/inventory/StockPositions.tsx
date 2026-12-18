import { quantityText } from "../workspace/ui-values";
import { positionLabel, type StockPosition } from "./stock-position-data";
export function PositionSummary({ positions }: { positions?: StockPosition[] }) {
  if (!positions?.length) return <>Chưa có vị trí có hàng</>;
  return (
    <ul className="inventory-position-summary">
      {positions.map((p) => (
        <li key={p.id}>
          {positionLabel(p)}
          {p.traceCode && ` · ${p.traceCode}`}
          <small>
            {quantityText(p.quantity)} hàng tốt
            {Number(p.quarantine) > 0 && ` · ${quantityText(p.quarantine)} cách ly`}
          </small>
        </li>
      ))}
    </ul>
  );
}

export function PositionBalances({ positions = [], unit }: { positions?: StockPosition[]; unit: string }) {
  // A shelf slot can contain multiple lots. Sum hundredths to match stock precision.
  const slots = new Map<string, { label: string; good: number; quarantine: number }>();
  for (const position of positions) {
    const key = JSON.stringify([position.shelf, position.level, position.bin]);
    const slot = slots.get(key) ?? { label: positionLabel(position), good: 0, quarantine: 0 };
    slot.good += Math.round(Number(position.quantity) * 100);
    slot.quarantine += Math.round(Number(position.quarantine) * 100);
    slots.set(key, slot);
  }
  const rows = [...slots.entries()].filter(([, slot]) => slot.good || slot.quarantine);
  const showQuarantine = rows.some(([, slot]) => slot.quarantine > 0);
  return (
    <div className="inventory-table-scroll">
      <table className="inventory-list-table inventory-slot-balances" aria-label="Tồn kho theo vị trí">
        <thead>
          <tr>
            <th scope="col">Vị trí</th>
            <th scope="col" className="inventory-number">Hàng tốt</th>
            {showQuarantine && <th scope="col" className="inventory-number">Cách ly</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(([key, slot]) => (
            <tr key={key}>
              <td>{slot.label}</td>
              <td className="inventory-number">{quantityText(slot.good / 100)} {unit}</td>
              {showQuarantine && <td className="inventory-number">{quantityText(slot.quarantine / 100)} {unit}</td>}
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={2}>Chưa có vị trí có hàng</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
