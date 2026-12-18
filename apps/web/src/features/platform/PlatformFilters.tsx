import { useId, useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";

export function PlatformFilters({
  children,
  advanced,
  count,
  reset,
}: {
  children: ReactNode;
  advanced: ReactNode;
  count: number;
  reset: () => void;
}) {
  const [expanded, toggle] = useState(count > 0);
  const id = useId();
  return (
    <div className="platform-toolbar">
      {children}
      <div className="ws-actions">
        <button
          type="button"
          className="ws-button ws-button--secondary"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => toggle(!expanded)}
        >
          <SlidersHorizontal size={16} aria-hidden="true" />
          Lọc nâng cao{count > 0 && ` (${count})`}
        </button>
        <button type="button" className="ws-text-link" onClick={reset}>
          Xóa bộ lọc
        </button>
      </div>
      <div className="platform-advanced" id={id} hidden={!expanded}>
        {advanced}
      </div>
    </div>
  );
}
