import { useId, useState } from "react";
import type {
  StockModelOption,
  useStockModelOptions,
} from "./stock-model-options";

export function PartGroupField({
  groups,
  value,
  onChange,
}: {
  groups: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const query = value.trim().toLocaleLowerCase("vi");
  const matches = [...new Set(groups)].filter((g) =>
    g.toLocaleLowerCase("vi").includes(query),
  );
  const expanded = open && matches.length > 0;
  function close() {
    setOpen(false);
    setActive(-1);
  }
  function choose(group: string) {
    onChange(group);
    close();
  }
  return (
    <div className="directory-search-picker restock-group">
      <label htmlFor={id}>Nhóm phụ tùng</label>
      <div className="directory-search-combobox">
        <input
          id={id}
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? id + "-list" : undefined}
          aria-activedescendant={
            expanded && active >= 0 ? id + "-" + active : undefined
          }
          placeholder="Chọn nhóm hoặc nhập tên mới"
          value={value}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={close}
          onChange={(e) => {
            onChange(e.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape" && expanded) {
              e.preventDefault();
              close();
            }
            if (e.key === "Enter") {
              e.preventDefault();
              if (expanded && matches[active]) choose(matches[active]);
              else close();
            }
            if (
              matches.length &&
              (e.key === "ArrowDown" || e.key === "ArrowUp")
            ) {
              e.preventDefault();
              setOpen(true);
              const next =
                e.key === "ArrowDown"
                  ? (active + 1) % matches.length
                  : active <= 0
                    ? matches.length - 1
                    : active - 1;
              setActive(next);
              requestAnimationFrame(() =>
                document
                  .getElementById(id + "-" + next)
                  ?.scrollIntoView({ block: "nearest" }),
              );
            }
          }}
        />
        {expanded && (
          <div className="directory-search-results">
            <ul role="listbox" id={id + "-list"} aria-label="Nhóm phụ tùng">
              {matches.map((name, i) => (
                <li
                  key={name}
                  id={id + "-" + i}
                  role="option"
                  aria-selected={active === i}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(name)}
                >
                  {name}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <small>Nhóm mới được tạo khi duyệt phiếu.</small>
    </div>
  );
}

const brandOf = (m: StockModelOption) => m.manufacturerName || m.manufacturer;
const typeOf = (m: StockModelOption) => m.categoryName || m.category || "";
const options = (names: string[]) =>
  [...new Set(names.filter(Boolean))].sort((a, b) => a.localeCompare(b, "vi"));

export function CompatibleModels({
  catalog,
  selected,
  onChange,
}: {
  catalog: ReturnType<typeof useStockModelOptions>;
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const [brand, setBrand] = useState("");
  const [category, setCategory] = useState("");
  const byBrand = catalog.items.filter((m) => !brand || brandOf(m) === brand);
  const matches = byBrand.filter((m) => !category || typeOf(m) === category);
  return (
    <fieldset className="inventory-form-span restock-models">
      <legend>Model tương thích (đã chọn {selected.length})</legend>
      <div className="inventory-ops-form">
        <label>
          Hãng thiết bị
          <select
            value={brand}
            disabled={!catalog.items.length}
            onChange={(e) => {
              setBrand(e.target.value);
              setCategory("");
            }}
          >
            <option value="">Tất cả hãng</option>
            {options(catalog.items.map(brandOf)).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          Loại thiết bị
          <select
            value={category}
            disabled={!byBrand.length}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">Tất cả loại</option>
            {options(byBrand.map(typeOf)).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="restock-model-list">
        {catalog.error ? (
          <p role="alert">Chưa tải được danh sách model.</p>
        ) : catalog.loading ? (
          <p>Đang tải model…</p>
        ) : matches.length ? (
          matches.map((m) => (
            <label className="inventory-check" key={m.id}>
              <input
                type="checkbox"
                checked={selected.includes(m.id)}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [...selected, m.id]
                      : selected.filter((id) => id !== m.id),
                  )
                }
              />
              {m.modelCode} · {m.name}
            </label>
          ))
        ) : (
          <p>Không có model phù hợp.</p>
        )}
      </div>
    </fieldset>
  );
}
