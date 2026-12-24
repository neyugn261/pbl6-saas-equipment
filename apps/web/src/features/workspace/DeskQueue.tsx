import { useId, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

export function DeskQueue<T>({
  items,
  itemKey,
  label,
  empty,
  summary,
  detail,
  footer,
}: {
  items: T[];
  itemKey: (item: T) => string;
  label: string;
  empty: string;
  summary: (item: T) => ReactNode;
  detail: (item: T) => ReactNode;
  footer?: ReactNode;
}) {
  const [selection, select] = useState<string>();
  const detailId = useId();
  const selected = items.find((item) => itemKey(item) === selection) ?? items[0];
  const selectedKey = selected === undefined ? undefined : itemKey(selected);

  return (
    <div className="service-desk-split">
      <section className="service-desk-list" aria-label={label}>
        {items.length ? (
          <ul>
            {items.map((item) => {
              const key = itemKey(item);
              return (
                <li key={key}>
                  <button
                    type="button"
                    className="workshop-queue-item"
                    aria-pressed={key === selectedKey}
                    aria-controls={detailId}
                    onClick={() => select(key)}
                  >
                    <span className="service-desk-item-summary">{summary(item)}</span>
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="service-desk-note">{empty}</p>
        )}
        {footer}
      </section>
      <section
        id={detailId}
        className="service-desk-detail"
        aria-label="Chi tiết mục đang chọn"
        aria-live="polite"
      >
        {selected === undefined ? (
          <p className="service-desk-note">Chi tiết sẽ hiển thị khi có mục để chọn.</p>
        ) : detail(selected)}
      </section>
    </div>
  );
}
