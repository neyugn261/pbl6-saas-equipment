import { useState } from "react";
import { DirectorySearchPicker } from "../../components/DirectorySearchPicker";
import { useDirectory } from "../../routes/registration-data";
type Option = { id: string; name: string; code?: string };
export default function PlatformPicker({
  label,
  path,
  selected,
  onChange,
  activeOnly = false,
}: {
  label: string;
  area?: string;
  activeOnly?: boolean;
  path: string | null;
  selected: string;
  onChange: (id: string) => void;
}) {
  const [chosen, choose] = useState<Option | null>(null);
  const kind = path?.includes("/plans") ? "plans" : "tenants";
  const current = useDirectory<Option>(
    "organization",
    selected && chosen?.id !== selected
      ? `/platform/filter-options/${kind}/${selected}`
      : null,
  );
  return (
    <DirectorySearchPicker<Option>
      compact
      activeOnly={activeOnly}
      area="organization"
      path={path ?? "/tenants"}
      label={label}
      placeholder={`Tất cả ${label.toLocaleLowerCase("vi")}`}
      detail={(row) => row.code ?? ""}
      selected={
        !selected
          ? null
          : chosen?.id === selected
            ? chosen
            : (current.value ?? {
                id: selected,
                name: current.error
                  ? "Không đọc được lựa chọn — chọn lại"
                  : "Đang tải lựa chọn…",
              })
      }
      onSelect={(row) => {
        choose(row);
        onChange(row?.id ?? "");
      }}
    />
  );
}
