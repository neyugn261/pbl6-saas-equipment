import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { AdminDialog } from "../../routes/administration-ui";
import {
  useDirectory,
  type DirectoryRow,
} from "../../routes/registration-data";
import type { CustomerRecord, Page } from "../../types/domain";
import {
  deliveryMethodLabels,
  registrationLabels,
  sellerHandoverLabels,
  type EquipmentFilters,
} from "./list-view";

const dateRanges = [
  {
    label: "Ngày hết hạn bảo hành",
    from: "warrantyEndFrom",
    to: "warrantyEndTo",
  },
  { label: "Ngày mua", from: "purchaseFrom", to: "purchaseTo" },
  { label: "Ngày bàn giao thực tế", from: "handoverFrom", to: "handoverTo" },
  {
    label: "Ngày lắp đặt thực tế",
    from: "installationFrom",
    to: "installationTo",
  },
] as const;

export default function EquipmentAdvancedFilters({
  initial,
  canFilterCustomer,
  canFilterRegistration,
  fixedSite = false,
  onApply,
  close,
}: {
  initial: EquipmentFilters;
  canFilterCustomer: boolean;
  canFilterRegistration: boolean;
  fixedSite?: boolean;
  onApply: (filters: EquipmentFilters) => void;
  close: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerQuery, setCustomerQuery] = useState("");
  useEffect(() => {
    if (!canFilterCustomer) return;
    const timer = window.setTimeout(
      () => setCustomerQuery(customerSearch.trim()),
      250,
    );
    return () => window.clearTimeout(timer);
  }, [canFilterCustomer, customerSearch]);
  const customers = useDirectory<Page<CustomerRecord>>(
    "organization",
    canFilterCustomer
      ? `/customers?page=1&pageSize=100${customerQuery ? `&q=${encodeURIComponent(customerQuery)}` : ""}`
      : null,
  );
  const sites = useDirectory<DirectoryRow[]>(
    "organization",
    !fixedSite && draft.customerId
      ? `/customers/${draft.customerId}/sites`
      : null,
  );
  const locations = useDirectory<DirectoryRow[]>(
    "organization",
    draft.siteId ? `/sites/${draft.siteId}/locations` : null,
  );
  const update = (values: Partial<EquipmentFilters>) =>
    setDraft((current) => ({ ...current, ...values }));
  const branches = useDirectory<Page<DirectoryRow>>(
    "organization",
    canFilterRegistration ? "/branches?status=ACTIVE&pageSize=100" : null,
  );

  return (
    <AdminDialog
      title="Bộ lọc nâng cao"
      className="equipment-filter-dialog"
      close={close}
    >
      <form
        className="equipment-filter-dialog__form"
        onSubmit={(event) => {
          event.preventDefault();
          onApply(draft);
        }}
      >
        <div className="equipment-filter-dialog__body">
          {canFilterRegistration && (
            <fieldset className="equipment-filter-group">
              <legend>Chi nhánh</legend>
              <div className="equipment-filter-grid">
                <label>
                  Chi nhánh bán
                  <select
                    disabled={branches.loading || !!branches.error}
                    value={draft.soldBranchId}
                    onChange={(e) => update({ soldBranchId: e.target.value })}
                  >
                    <option value="">Tất cả</option>
                    {branches.value?.items.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Chi nhánh chỉ định riêng
                  <select
                    disabled={branches.loading || !!branches.error}
                    value={draft.serviceBranchId}
                    onChange={(e) =>
                      update({ serviceBranchId: e.target.value })
                    }
                  >
                    <option value="">Tất cả</option>
                    {branches.value?.items.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {branches.error && <p role="alert">Chưa tải được chi nhánh.</p>}
            </fieldset>
          )}
          <fieldset className="equipment-filter-group">
            <legend>
              {canFilterCustomer ? "Khách hàng và địa điểm" : "Địa điểm"}
            </legend>
            <div className="equipment-filter-grid">
              {canFilterCustomer && (
                <>
                  <label>
                    <span>Tìm khách hàng</span>
                    <span className="equipment-search-input">
                      <Search size={16} aria-hidden="true" />
                      <input
                        type="search"
                        maxLength={100}
                        placeholder="Mã hoặc tên khách hàng"
                        value={customerSearch}
                        onChange={(event) =>
                          setCustomerSearch(event.target.value)
                        }
                      />
                    </span>
                  </label>
                  <label>
                    <span>Khách hàng</span>
                    <select
                      aria-label="Lọc theo khách hàng"
                      value={draft.customerId}
                      disabled={customers.loading || !!customers.error}
                      onChange={(event) =>
                        update({
                          customerId: event.target.value,
                          siteId: "",
                          locationId: "",
                        })
                      }
                    >
                      <option value="">
                        {customers.loading ? "Đang tải…" : "Tất cả khách hàng"}
                      </option>
                      {draft.customerId &&
                        !customers.value?.items.some(
                          (row) => row.id === draft.customerId,
                        ) && (
                          <option value={draft.customerId}>
                            Khách hàng đã chọn
                          </option>
                        )}
                      {customers.value?.items.map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.code} · {row.name}
                        </option>
                      ))}
                    </select>
                    {customers.error && (
                      <small role="alert">{customers.error}</small>
                    )}
                  </label>
                </>
              )}
              {!fixedSite && (
                <label>
                  <span>Cơ sở khách hàng</span>
                  <select
                    aria-label="Lọc theo cơ sở khách hàng"
                    value={draft.siteId}
                    disabled={
                      !draft.customerId || sites.loading || !!sites.error
                    }
                    onChange={(event) =>
                      update({ siteId: event.target.value, locationId: "" })
                    }
                  >
                    <option value="">
                      {!draft.customerId
                        ? "Chọn khách hàng trước"
                        : sites.loading
                          ? "Đang tải…"
                          : "Tất cả cơ sở"}
                    </option>
                    {draft.siteId &&
                      !sites.value?.some((row) => row.id === draft.siteId) && (
                        <option value={draft.siteId}>Cơ sở đã chọn</option>
                      )}
                    {sites.value?.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.code ? `${row.code} · ` : ""}
                        {row.name}
                      </option>
                    ))}
                  </select>
                  {sites.error && <small role="alert">{sites.error}</small>}
                </label>
              )}
              <label>
                <span>Vị trí lắp đặt</span>
                <select
                  aria-label="Lọc theo vị trí lắp đặt"
                  value={draft.locationId}
                  disabled={
                    !draft.siteId || locations.loading || !!locations.error
                  }
                  onChange={(event) =>
                    update({ locationId: event.target.value })
                  }
                >
                  <option value="">
                    {!draft.siteId
                      ? "Chọn cơ sở trước"
                      : locations.loading
                        ? "Đang tải…"
                        : "Tất cả vị trí"}
                  </option>
                  {draft.locationId &&
                    !locations.value?.some(
                      (row) => row.id === draft.locationId,
                    ) && (
                      <option value={draft.locationId}>Vị trí đã chọn</option>
                    )}
                  {locations.value?.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.code ? `${row.code} · ` : ""}
                      {row.name}
                    </option>
                  ))}
                </select>
                {locations.error && (
                  <small role="alert">{locations.error}</small>
                )}
              </label>
            </div>
          </fieldset>
          <fieldset className="equipment-filter-group">
            <legend>Tình trạng thiết bị</legend>
            <div className="equipment-filter-grid equipment-filter-grid--status">
              <label>
                <span>Tình trạng lắp đặt</span>
                <select
                  value={draft.installationDateMissing}
                  onChange={(event) =>
                    update({ installationDateMissing: event.target.value })
                  }
                >
                  <option value="">Tất cả</option>
                  <option value="YES">Chưa ghi nhận ngày lắp</option>
                  <option value="NO">Đã ghi nhận ngày lắp</option>
                </select>
              </label>
              {canFilterRegistration &&
                (
                  [
                    ["registrationStatus", "Hồ sơ dịch vụ", registrationLabels],
                    [
                      "deliveryMethod",
                      "Hình thức bàn giao",
                      deliveryMethodLabels,
                    ],
                    [
                      "sellerHandoverStatus",
                      "Trạng thái theo bên bán",
                      sellerHandoverLabels,
                    ],
                  ] as const
                ).map(([key, label, options]) => (
                  <label key={key}>
                    <span>{label}</span>
                    <select
                      value={draft[key]}
                      onChange={(event) =>
                        update({ [key]: event.target.value })
                      }
                    >
                      <option value="">Tất cả</option>
                      {Object.entries(options).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
            </div>
          </fieldset>
          <fieldset className="equipment-filter-group equipment-filter-dates">
            <legend>Khoảng ngày</legend>
            {dateRanges.map(({ label, from, to }) => (
              <div
                key={from}
                className="equipment-date-filter"
                role="group"
                aria-label={label}
              >
                <span className="equipment-date-filter__label">{label}</span>
                <label>
                  <span>Từ ngày</span>
                  <input
                    type="date"
                    aria-label={label + " từ ngày"}
                    value={draft[from]}
                    onChange={(event) => update({ [from]: event.target.value })}
                  />
                </label>
                <label>
                  <span>Đến ngày</span>
                  <input
                    type="date"
                    aria-label={label + " đến ngày"}
                    value={draft[to]}
                    onChange={(event) => update({ [to]: event.target.value })}
                  />
                </label>
              </div>
            ))}
          </fieldset>
        </div>
        <footer className="equipment-filter-dialog__actions">
          <button
            type="button"
            className="ws-button ws-button--secondary"
            onClick={close}
          >
            Hủy
          </button>
          <button type="submit" className="ws-button">
            Áp dụng
          </button>
        </footer>
      </form>
    </AdminDialog>
  );
}
