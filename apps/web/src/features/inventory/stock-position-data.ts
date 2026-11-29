export type StockPosition = {
  id: string;
  shelf: string;
  level: string;
  bin: string;
  traceCode: string;
  quantity: string;
  quarantine: string;
};
export const positionLabel = (
  p: Pick<StockPosition, "shelf" | "level" | "bin">,
) =>
  [
    p.shelf && `Kệ ${p.shelf}`,
    p.level && `Tầng ${p.level}`,
    p.bin && `Ô ${p.bin}`,
  ]
    .filter(Boolean)
    .join(" / ") || "Chưa xác định vị trí";
