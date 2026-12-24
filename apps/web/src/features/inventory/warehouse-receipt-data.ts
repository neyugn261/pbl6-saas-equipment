import {
  parseCsvFile,
  parseXlsxWorkbook,
  excelDate,
  workbookSourceRow,
} from "../equipment/spreadsheet";

export const receiptColumns = [
  "sku",
  "quantity",
  "name",
  "unit",
  "allowFractional",
  "description",
  "groupName",
  "manufacturer",
  "manufacturerCode",
  "specifications",
  "shelf",
  "level",
  "bin",
  "lotNumber",
  "serialNumber",
  "expiresOn",
  "trackingMode",
  "trackExpiry",
  "compatibleModelCodes",
  "standardPrice",
  "costPrice",
];
export const receiptLimit = 100;
export const receiptFileLimit = 2 * 1024 * 1024;

export type ReceiptLine = {
  compatibleModelCodes?: string[];
  standardPrice?: string;
  costPrice?: string;
  sku: string;
  lotNumber?: string;
  serialNumber?: string;
  expiresOn?: string;
  trackingMode?: string;
  trackExpiry?: boolean;
  quantity: string;
  name?: string;
  unit?: string;
  allowFractional?: boolean;
  description?: string;
  groupName?: string;
  manufacturer?: string;
  manufacturerCode?: string;
  specifications?: string;
  shelf?: string;
  level?: string;
  bin?: string;
};

export function receiptLine(values: Record<string, string>): ReceiptLine {
  const prices: Pick<ReceiptLine, "standardPrice" | "costPrice"> = {};
  for (const field of ["standardPrice", "costPrice"] as const) {
    const value = values[field]?.trim().replace(",", ".");
    if (!value) continue;
    if (!/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/.test(value))
      throw new Error(`Cột ${field} phải là giá không âm, tối đa 12 chữ số nguyên và 2 chữ số thập phân.`);
    prices[field] = value;
  }
  const codes = values.compatibleModelCodes?.trim();
  const compatibleModelCodes = [...new Set(codes?.split(/[,;\n]/).map(code => code.trim()).filter(Boolean))];
  if (codes && (!compatibleModelCodes.length || compatibleModelCodes.length > 100 || compatibleModelCodes.some(code => code.length > 151)))
    throw new Error("Nhập tối đa 100 mã model, mỗi mã gồm cả tiền tố hãng dài tối đa 151 ký tự.");
  const sku = values.sku?.trim();
  const quantity = values.quantity?.trim().replace(",", ".");
  const name = values.name?.trim();
  const unit = values.unit?.trim();
  const description = values.description?.trim();
  const fractional = values.allowFractional?.trim().toLowerCase();
  if ((!sku && !(name && unit)) || (sku?.length ?? 0) > 100)
    throw new Error("Mã phụ tùng phải có từ 1 đến 100 ký tự.");
  if (
    !quantity ||
    !/^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/.test(quantity) ||
    Number(quantity) <= 0
  )
    throw new Error(
      "Số lượng phải lớn hơn 0, tối đa 10 chữ số nguyên và 2 chữ số thập phân.",
    );
  if (
    (!sku && Boolean(name) !== Boolean(unit)) ||
    (name?.length ?? 0) > 200 ||
    (unit?.length ?? 0) > 30
  )
    throw new Error("Nhập cả tên và đơn vị khi khai báo phụ tùng mới.");
  const yes = ["true", "1", "co", "có"];
  const no = ["false", "0", "khong", "không"];
  const expiry = values.trackExpiry?.trim().toLowerCase();
  if (expiry && ![...yes, ...no].includes(expiry))
    throw new Error("Cột trackExpiry dùng true hoặc false.");
  if (
    values.trackingMode?.trim() &&
    !["NONE", "LOT", "SERIAL"].includes(values.trackingMode.trim())
  )
    throw new Error("Cột trackingMode dùng NONE, LOT hoặc SERIAL.");
  if (values.expiresOn?.trim()) {
    const value = values.expiresOn.trim();
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value
    )
      throw new Error("Hạn dùng phải là ngày hợp lệ dạng YYYY-MM-DD.");
  }
  if (fractional && ![...yes, ...no].includes(fractional))
    throw new Error("Cột allowFractional dùng true hoặc false.");
  const allowFractional = fractional ? yes.includes(fractional) : undefined;
  if (allowFractional === false && !Number.isInteger(Number(quantity)))
    throw new Error("Phụ tùng đếm theo đơn vị nguyên không nhận số lượng lẻ.");
  if ((description?.length ?? 0) > 4000)
    throw new Error("Mô tả tối đa 4.000 ký tự.");
  const details = Object.fromEntries(
    [
      "groupName",
      "manufacturer",
      "manufacturerCode",
      "specifications",
      "shelf",
      "level",
      "bin",
      "lotNumber",
      "serialNumber",
      "expiresOn",
      "trackingMode",
    ]
      .filter((k) => values[k]?.trim())
      .map((k) => [k, values[k].trim()]),
  );

  return {
    ...(values.trackExpiry
      ? { trackExpiry: yes.includes(values.trackExpiry.trim().toLowerCase()) }
      : {}),
    ...details,
    ...prices,
    ...(compatibleModelCodes.length ? { compatibleModelCodes } : {}),
    sku: sku ?? "",
    quantity,
    ...(name ? { name } : {}),
    ...(unit ? { unit } : {}),
    ...(allowFractional === undefined ? {} : { allowFractional }),
    ...(description ? { description } : {}),
  };
}

export async function readWarehouseReceipt(file: File) {
  if (file.size > receiptFileLimit) throw new Error("Chọn tệp không quá 2 MB.");
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension !== "csv" && extension !== "xlsx")
    throw new Error("Chọn tệp CSV hoặc XLSX.");
  const workbook =
    extension === "xlsx"
      ? await parseXlsxWorkbook(file, 8 * 1024 * 1024)
      : null;
  const rows = workbook
    ? (workbook["Phụ tùng"] ?? Object.values(workbook)[0])
    : await parseCsvFile(file);
  const info = workbook?.["Thông tin phiếu"] ?? [];
  const metadata = Object.fromEntries(info.map((r) => [r.field, r.value]));
  const receivedOn = metadata.receivedOn
    ? excelDate(metadata.receivedOn)
    : undefined;
  if (!rows?.length) throw new Error("Tệp chưa có dòng phụ tùng.");
  if (rows.length > receiptLimit)
    throw new Error(`Một lô tối đa ${receiptLimit} dòng.`);
  const headers = Object.keys(rows[0]);
  if (
    !headers.includes("sku") ||
    !headers.includes("quantity") ||
    headers.some((header) => !receiptColumns.includes(header))
  )
    throw new Error("Cột không khớp mẫu. Hai cột bắt buộc là sku và quantity.");

  const lines: ReceiptLine[] = [];
  const rowNumbers: number[] = [];
  const errors: { row: number; sku?: string; message: string }[] = [];
  const seen = new Set<string>();
  for (const [index, row] of rows.entries()) {
    const sourceRow = workbookSourceRow(row, index);
    try {
      const item = receiptLine(row);
      const identity = JSON.stringify([item.sku, item.lotNumber ?? '', item.serialNumber ?? '', item.expiresOn ?? '', item.shelf ?? '', item.level ?? '', item.bin ?? '']);
      if (
        item.sku && item.shelf && item.level && item.bin &&
        seen.has(identity)
      )
        throw new Error(`Mã ${item.sku} trùng lô và vị trí. Gộp số lượng vào một dòng.`);
      if (item.sku)
        seen.add(identity);
      lines.push(item);
      rowNumbers.push(sourceRow);
    } catch (error) {
      errors.push({
        row: sourceRow,
        sku: row.sku,
        message: error instanceof Error ? error.message : "Dữ liệu chưa hợp lệ.",
      });
    }
  }
  return {
    lines,
    sourceRows: new Map(rows.map((row, index) => [workbookSourceRow(row, index), row])),
    rowNumbers,
    errors,
    receivedOn,
    restockCode: metadata.restockCode?.trim(),
    documentReference: metadata.documentReference,
    note: metadata.note,
  };
}
