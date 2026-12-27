import { useEffect, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import "./management.css";

export default function TableToolbar({
  compact = false,
  query,
  onQuery,
  placeholder = "Tìm theo tên hoặc mã…",
  children,
  actions,
  onReset,
}: {
  compact?: boolean;
  query: string;
  onQuery: (value: string) => void;
  placeholder?: string;
  children?: ReactNode;
  actions?: ReactNode;
  onReset?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState({ base: query, value: query });
  const draft =
    editing.base === query || editing.value.trim() === query
      ? editing.value
      : query;
  useEffect(() => {
    if (draft.trim() === query) return;
    const timer = window.setTimeout(() => onQuery(draft.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [draft, query, onQuery]);
  return (
    <form
      className="ws-toolbar management-toolbar"
      role="search"
      aria-label="Tìm kiếm và lọc danh sách"
      onSubmit={(event) => {
        event.preventDefault();
        onQuery(draft.trim());
      }}
    >
      <label className="management-toolbar__search">
        Tìm kiếm
        <span className="ws-search">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            maxLength={100}
            aria-label="Tìm kiếm danh sách"
            placeholder={placeholder}
            value={draft}
            onChange={(event) =>
              setEditing({ base: query, value: event.target.value })
            }
          />
        </span>
      </label>
      {compact && <button type="button" className="sq-filters ws-button ws-button--secondary" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? 'Thu gọn bộ lọc' : onReset ? 'Bộ lọc và sắp xếp · Đang lọc' : 'Bộ lọc và sắp xếp'}
      </button>}
      {children}
      <div className="management-toolbar__actions">
        <button type="submit" className="ws-button">Tìm</button>
        {onReset && (
          <button
            type="button"
            className="ws-button ws-button--secondary"
            onClick={() => {
              setEditing({ base: query, value: "" });
              onReset();
            }}
          >
            Xóa bộ lọc
          </button>
        )}
        {actions}
      </div>
    </form>
  );
}
