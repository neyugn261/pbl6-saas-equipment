export function priceText(value: string | null | undefined, currency = "VND") {
  return value == null
    ? "Chưa cấu hình"
    : `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(value))} ${currency}`;
}

export const partFieldLabels: Record<string, string> = {
  name: "Tên phụ tùng", groupName: "Nhóm phụ tùng", manufacturer: "Hãng sản xuất",
  manufacturerCode: "Mã linh kiện của hãng", specifications: "Thông số", description: "Mô tả",
  compatibleModels: "Model tương thích", standardPrice: "Giá niêm yết", costPrice: "Giá vốn",
};
