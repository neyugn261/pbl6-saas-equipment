export const costMoney = (value: string | number | null | undefined) =>
  value == null
    ? "Chưa ghi nhận"
    : new Intl.NumberFormat("vi-VN", {
        style: "currency",
        currency: "VND",
        maximumFractionDigits: 0,
      }).format(Number(value));
