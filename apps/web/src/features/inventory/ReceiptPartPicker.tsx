import { DirectorySearchPicker } from "../../components/DirectorySearchPicker";

export type ReceiptPart = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  allowFractional: boolean;
  compatibleModels?: string[];
  trackingMode?: string;
  trackExpiry?: boolean;
};

export function ReceiptPartPicker({
  selected,
  onSelect,
  disabled,
  modelId,
}: {
  selected: ReceiptPart | null;
  onSelect: (part: ReceiptPart | null) => void;
  disabled: boolean;
  modelId?: string;
}) {
  const params = new URLSearchParams({ sort: "name" });
  if (modelId) params.set("compatibleModelId", modelId);
  return (
    <DirectorySearchPicker
      area="inventory"
      path={`/parts?${params}`}
      autoFocus={Boolean(modelId)}
      label="Phụ tùng"
      placeholder="Tìm mã hoặc tên phụ tùng…"
      detail={(part) => `${part.sku} · ${part.unit}`}
      selected={selected}
      onSelect={onSelect}
      disabled={disabled}
      required
    />
  );
}
