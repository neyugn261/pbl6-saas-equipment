import type { SheetRow } from "./spreadsheet";

export const modelWarrantyColumns = [
  "manufacturerCode",
  "manufacturerName",
  "categoryCode",
  "categoryName",
  "modelCode",
  "modelName",
  "policyCode",
  "policyVersion",
  "warrantyStatus",
  "startBasis",
  "durationMonths",
  "scope",
  "coveredCauses",
  "exclusions",
  "customerTerms",
];
export {
  serviceCatalogueWorkbook,
  serviceHandoverWorkbook,
} from "./handover-file";
export function catalogueImportRows(workbook: Record<string, SheetRow[]>) {
  const rows = workbook["Model và bảo hành"] ?? [];
  if (!rows.length) throw new Error("Cần sheet Model và bảo hành có dữ liệu.");
  if (rows.length > 2000) throw new Error("Mỗi lần nhập tối đa 2.000 model.");
  const seen = new Set<string>();
  return rows.map((model, index) => {
    const key = [model.manufacturerCode, model.categoryCode, model.modelCode]
      .join("\u0000")
      .toUpperCase();
    if (seen.has(key))
      throw new Error(`Model và bảo hành dòng ${index + 2}: trùng model.`);
    seen.add(key);
    return {
      ...Object.fromEntries(
        modelWarrantyColumns
          .slice(0, 6)
          .flatMap((key) => (model[key] ? [[key, model[key]]] : [])),
      ),
      policyCode: model.policyCode,
      policyVersion: model.policyVersion,
      warranty: Object.fromEntries([
        ["status", model.warrantyStatus],
        ...modelWarrantyColumns
          .slice(9)
          .flatMap((key) => (model[key] ? [[key, model[key]]] : [])),
      ]),
    };
  });
}
