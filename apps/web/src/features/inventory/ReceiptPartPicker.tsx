import { DirectorySearchPicker } from "../../components/DirectorySearchPicker";

export type ReceiptPart = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  allowFractional: boolean;
  trackingMode?: string;
  trackExpiry?: boolean;
};

export function ReceiptPartPicker({ selected, onSelect, disabled }: {
  selected: ReceiptPart | null;
  onSelect: (part: ReceiptPart | null) => void;
  disabled: boolean;
}) {
  return (
    <DirectorySearchPicker
      area="inventory"
      path="/parts"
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
