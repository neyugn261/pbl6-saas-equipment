import type { ReactNode } from "react";

export function DeskQueue<T>({ items, label, empty, renderRow, footer }: {
  items: T[];
  label: string;
  empty: string;
  renderRow: (item: T) => ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section aria-label={label}>
      {items.length ? items.map(renderRow) : <p className="desk-empty">{empty}</p>}
      {footer}
    </section>
  );
}
