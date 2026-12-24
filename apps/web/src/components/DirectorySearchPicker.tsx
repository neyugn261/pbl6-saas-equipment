import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Search } from "lucide-react";
import type { Page } from "../types/domain";
import { useWorkspaceData, type Area } from "../features/workspace/workspace-data";
import "./directory-search-picker.css";

const pageSize = 12;

export function DirectorySearchPicker<T extends { id: string; name: string }>({
  area, path, label, placeholder, detail, selected, onSelect, disabled = false, required = false, compact = false, activeOnly = true, autoFocus = false,
}: {
  area: Area;
  path: string;
  label: string;
  placeholder: string;
  detail: (row: T) => string;
  selected: T | null;
  onSelect: (row: T | null) => void;
  disabled?: boolean;
  required?: boolean;
  compact?: boolean;
  activeOnly?: boolean;
  autoFocus?: boolean;
}) {
  const name = label.toLocaleLowerCase("vi");
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [revision, setRevision] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const listId = useId();
  const expanded = open && !disabled;
  const searching = draft.trim() !== query;
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (activeOnly) params.set('status', 'ACTIVE');
  if (query) params.set("q", query);
  const result = useWorkspaceData<Page<T>>(
    area,
    expanded && !searching ? `${path}${path.includes("?") ? "&" : "?"}${params}` : null,
    revision,
  );
  const rows = result.data?.items ?? [];
  const highlighted = rows[highlight];

  useEffect(() => {
    if (!searching) return;
    const timer = window.setTimeout(() => {
      setQuery(draft.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [draft, searching]);

  function close() {
    setOpen(false);
    setHighlight(-1);
  }

  function choose(row: T) {
    onSelect(row);
    setDraft("");
    setQuery("");
    setPage(1);
    close();
  }

  function changePage(next: number) {
    setPage(next);
    setHighlight(-1);
    input.current?.focus();
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && expanded) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      if (rows.length) {
        const next = event.key === "ArrowDown" ? highlight + 1 : highlight < 0 ? rows.length - 1 : highlight - 1;
        const index = Math.max(0, Math.min(next, rows.length - 1));
        setHighlight(index);
        document.getElementById(`${listId}-${index}`)?.scrollIntoView({ block: "nearest" });
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (expanded && highlighted) choose(highlighted);
      else setOpen(true);
    }
  }

  return (
    <div className={`directory-search-picker${compact ? ' platform-picker' : ''}`} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}>
      <label className="ws-label" htmlFor={inputId}>
        <span>{label}{required && <span className="directory-search-required" aria-hidden="true"> *</span>}</span>
      </label>
      <div className="directory-search-combobox">
        <div className="ws-search">
          <Search size={17} aria-hidden="true" />
          <input
            ref={input}
            id={inputId}
            type="search"
            role="combobox"
            aria-required={required}
            aria-autocomplete="list"
            aria-expanded={expanded}
            aria-controls={expanded ? listId : undefined}
            aria-activedescendant={expanded && highlighted ? `${listId}-${highlight}` : undefined}
            autoComplete="off"
            autoFocus={autoFocus}
            maxLength={100}
            placeholder={compact && selected ? selected.name : placeholder}
            disabled={disabled}
            value={draft}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onChange={(event) => {
              setDraft(event.target.value);
              setHighlight(-1);
              setOpen(true);
              if (selected) onSelect(null);
            }}
            onKeyDown={keyDown}
          />
        </div>
        {expanded && (
          <div className="directory-search-results">
            <ul id={listId} role="listbox" aria-label={`Kết quả tìm ${name}`} aria-busy={searching || result.loading}>
              {rows.map((row, index) => (
                <li
                  key={row.id}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === highlight}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(row)}
                >
                  <strong>{row.name}</strong>
                  <small>{detail(row)}</small>
                </li>
              ))}
            </ul>
            {(searching || result.loading) && <p role="status">Đang tìm {name}…</p>}
            {result.error && (
              <div className="directory-search-page">
                <p role="alert">{result.error}</p>
                <button type="button" className="ws-button ws-button--secondary" onClick={() => {
                  setRevision(value => value + 1);
                  input.current?.focus();
                }}>Thử lại</button>
              </div>
            )}
            {!searching && result.data && !rows.length && <p role="status">Không tìm thấy {name} phù hợp.</p>}
            {result.data && (page > 1 || result.data.total > pageSize) && (
              <div className="directory-search-page">
                <small>Trang {page}/{Math.max(1, Math.ceil(result.data.total / pageSize))}</small>
                <div className="ws-actions">
                  <button type="button" className="ws-button ws-button--secondary" disabled={page === 1} onClick={() => changePage(page - 1)}>Trước</button>
                  <button type="button" className="ws-button ws-button--secondary" disabled={page * pageSize >= result.data.total} onClick={() => changePage(page + 1)}>Sau</button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      {selected && compact && <button className="platform-picker-clear" type="button" aria-label={`Xóa ${label.toLocaleLowerCase('vi')}`} onClick={() => { onSelect(null); setDraft(''); setQuery(''); input.current?.focus(); }}>×</button>}
      {selected && !compact && (
        <div className="directory-search-selection" role="group" aria-label={`${label} đã chọn`}>
          <div>
            <strong>{selected.name}</strong>
            <small>{detail(selected)}</small>
          </div>
          <button type="button" className="ws-button ws-button--secondary" disabled={disabled}
            onClick={() => { onSelect(null); setOpen(true); input.current?.focus(); }}>
            Đổi {name}
          </button>
        </div>
      )}
    </div>
  );
}
