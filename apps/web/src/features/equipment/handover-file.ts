import type { SheetRow, WorkbookSheet } from "./spreadsheet";

export type HandoverModel = {
  manufacturer: string;
  manufacturerCode?: string | null;
  manufacturerName?: string | null;
  modelCode: string;
  name: string;
  category?: string | null;
  categoryCode?: string | null;
  categoryName?: string | null;
  taxonomyReviewRequired?: boolean;
};

export const demoHandoverModels = [
  { manufacturerCode: "MFG-MEDIVIET", manufacturer: "Mediviet", categoryCode: "CAT-MAY-SIEU-AM", category: "Máy siêu âm", modelCode: "US-100", name: "Máy siêu âm US-100" },
  { manufacturerCode: "MFG-VINAPUMP", manufacturer: "VinaPump", categoryCode: "CAT-MAY-BOM", category: "Máy bơm", modelCode: "PUMP-200", name: "Máy bơm PUMP-200" },
] satisfies HandoverModel[];

export const customerSiteColumns = ["customerCode", "customerName", "taxCode", "customerAddress", "siteCode", "siteName", "siteAddress", "contactCode", "contactName", "contactPosition", "contactPhone", "contactEmail", "handoverContact"];
export const equipmentColumns = ["documentNo", "documentDate", "deliveryMethod", "deliveryEvidence", "customerCode", "siteCode", "locationCode", "locationName", "manufacturerCode", "manufacturerName", "categoryCode", "categoryName", "modelCode", "modelName", "displayName", "serialNumber", "assetCode", "purchaseDate", "actualHandoverDate", "installationDate", "commissionedDate", "policyCode", "policyVersion", "warrantyStatus", "maintenanceStatus"];
export const serviceTermColumns = ["policyCode", "policyVersion", "serviceType", "provider", "durationMonths", "effectiveDate", "endDate", "scope", "coveredCauses", "exclusions", "customerTerms", "maintenanceCount", "frequencyValue", "frequencyUnit", "fixedDates", "appendix"];
export const termGroups = [
  { type: "WARRANTY", prefix: "warranty", fields: ["provider", "durationMonths", "effectiveDate", "endDate", "scope", "coveredCauses", "exclusions", "customerTerms", "appendix"] },
  { type: "MAINTENANCE", prefix: "maintenance", fields: ["provider", "durationMonths", "effectiveDate", "endDate", "scope", "coveredCauses", "exclusions", "customerTerms", "maintenanceCount", "frequencyValue", "frequencyUnit", "fixedDates", "appendix"] },
];
export const termColumn = (prefix: string, field: string) =>
  field.startsWith(prefix) ? field : prefix + field[0].toUpperCase() + field.slice(1);
export const csvColumns = [...new Set([
  ...customerSiteColumns, "customerAdminName", "customerAdminEmail",
  ...equipmentColumns, "sellerHandoverStatus", "locationPath",
  ...termGroups.flatMap(({ prefix, fields }) => fields.map(field => termColumn(prefix, field))),
])];
const demoCompanies = [
  ["Thiết bị An Phát", "Văn phòng Đà Nẵng", "Nguyễn An", "Đà Nẵng"],
  ["Cơ điện Sao Mai", "Xưởng lắp ráp", "Trần Bình", "Hà Nội"],
  ["Kỹ thuật Hoàng Gia", "Trung tâm kỹ thuật", "Lê Chi", "Hải Phòng"],
  ["Dịch vụ Phú An", "Cơ sở vận hành", "Phạm Dũng", "TP. Hồ Chí Minh"],
  ["Công nghệ Tân Việt", "Xưởng kiểm tra thiết bị", "Võ Giang", "Cần Thơ"],
];

export function handoverWorkbook(models: HandoverModel[] = []): WorkbookSheet[] {
  const modelCatalog = models.filter(model => model.manufacturerCode && model.categoryCode && !model.taxonomyReviewRequired);
  if (!modelCatalog.length) return [
    { name: "Khách hàng và cơ sở", headers: customerSiteColumns, rows: [] },
    { name: "Thiết bị bàn giao", headers: equipmentColumns, rows: [] },
    { name: "Điều khoản dịch vụ", headers: serviceTermColumns, rows: [] },
  ];
  const customers = demoCompanies.map(([company, siteName, contactName, city], index) => {
    const customerCode = `MAU-KH-0${index + 1}`;
    return {
      customerCode, customerName: `Công ty ${company} (mẫu)`, customerAddress: city,
      // Keep the first site's code so the first ten devices from the previous sample can be reused.
      siteCode: index === 0 ? "CS-01" : `${customerCode}-CS-01`,
      siteName, siteAddress: `Khu kỹ thuật, ${city}`,
      contactCode: "LH-01", contactName, contactPosition: "Phụ trách thiết bị",
      contactPhone: `090000005${index + 1}`, contactEmail: `demo-company-${index + 1}@example.test`, handoverContact: "YES",
    };
  });
  const equipment: SheetRow[] = customers.flatMap((customer, companyIndex) =>
    Array.from({ length: 10 }, (_, index) => {
      const model = modelCatalog[(companyIndex * 10 + index) % modelCatalog.length];
      const number = companyIndex * 10 + index + 1;
      const customerSite = index < 5;
      return {
        customerCode: customer.customerCode, siteCode: customer.siteCode,
        documentNo: `MAU-BG-0${companyIndex + 1}-${customerSite ? "CS" : "CH"}`,
        documentDate: "2026-11-10", deliveryMethod: customerSite ? "CUSTOMER_SITE" : "STORE",
        deliveryEvidence: "Chứng từ minh họa dùng cho dữ liệu mẫu",
        locationCode: customerSite ? "VT-01" : "", locationName: customerSite ? "Khu đặt thiết bị" : "",
        manufacturerCode: model.manufacturerCode!, manufacturerName: model.manufacturerName ?? model.manufacturer,
        categoryCode: model.categoryCode!, categoryName: model.categoryName ?? model.category ?? "",
        modelCode: model.modelCode, modelName: model.name, displayName: `${model.name} · Mẫu ${number}`,
        serialNumber: String(number).padStart(12, "0"), assetCode: `MAU-TS-${String(number).padStart(4, "0")}`,
        purchaseDate: "2026-11-01", actualHandoverDate: "2026-11-10",
        installationDate: customerSite ? "2026-11-11" : "", commissionedDate: customerSite ? "2026-11-12" : "",
        policyCode: customerSite ? "MAU-BH-BT" : "MAU-BH", policyVersion: "1",
        warrantyStatus: "YES", maintenanceStatus: customerSite ? "YES" : "NO",
      };
    }),
  );
  const warrantyTerms = { policyVersion: "1", serviceType: "WARRANTY", provider: "Bên bán (dữ liệu mẫu)",
    scope: "Lỗi kỹ thuật của thiết bị", coveredCauses: "Lỗi linh kiện", exclusions: "Hư hỏng do va đập",
    customerTerms: "Áp dụng theo chứng từ mẫu. Kiểm tra nguyên nhân khi tiếp nhận sự cố." };
  return [
    { name: "Khách hàng và cơ sở", headers: customerSiteColumns, rows: customers },
    { name: "Thiết bị bàn giao", headers: equipmentColumns, rows: equipment },
    { name: "Điều khoản dịch vụ", headers: serviceTermColumns, rows: [
      { ...warrantyTerms, policyCode: "MAU-BH-BT", durationMonths: "24" },
      { ...warrantyTerms, policyCode: "MAU-BH", durationMonths: "12" },
      { policyCode: "MAU-BH-BT", policyVersion: "1", serviceType: "MAINTENANCE", provider: "Bên bán (dữ liệu mẫu)",
        scope: "Kiểm tra định kỳ", maintenanceCount: "2", frequencyValue: "6", frequencyUnit: "MONTH",
        effectiveDate: "2026-11-10", endDate: "2027-11-10", fixedDates: "2027-05-10;2027-11-10",
        customerTerms: "Hai lần theo lịch cam kết", appendix: "MAU-PL-01" },
    ] },
  ];
}

export function handoverCsvRows([customers, equipment, terms]: WorkbookSheet[]): SheetRow[] {
  return equipment.rows.map(row => {
    const customer = customers.rows.find(item => item.customerCode === row.customerCode && item.siteCode === row.siteCode);
    const values = termGroups.flatMap(({ type, prefix, fields }) => {
      const term = terms.rows.find(item => item.policyCode === row.policyCode && item.policyVersion === row.policyVersion && item.serviceType === type);
      return term ? fields.map(field => [termColumn(prefix, field), term[field] ?? ""]) : [];
    });
    const siteDelivery = row.deliveryMethod === "CUSTOMER_SITE";
    const withoutMaintenance = row.maintenanceStatus === "NO";
    const noServices = withoutMaintenance && row.assetCode.endsWith("0");
    const awaitingDelivery = siteDelivery && row.assetCode.endsWith("5");
    return {
      ...customer, ...row, ...Object.fromEntries(values),
      customerAdminName: customer?.contactName ?? "",
      customerAdminEmail: customer?.contactEmail ?? "",
      sellerHandoverStatus: awaitingDelivery ? "PENDING" : "DELIVERED",
      ...(siteDelivery ? {
        locationCode: "P-01", locationName: "Phòng thiết bị",
        locationPath: "BUILDING|A|Tòa nhà A>FLOOR|T1|Tầng 1>AREA|KT|Khu kỹ thuật>ROOM|P-01|Phòng thiết bị",
      } : {}),
      ...(noServices ? { policyCode: "", policyVersion: "" } : {}),
      ...(noServices || awaitingDelivery ? {
        warrantyStatus: noServices ? "NO" : "UNKNOWN",
        ...Object.fromEntries(termGroups[0].fields.map(field => [termColumn("warranty", field), ""])),
      } : {}),
      ...(awaitingDelivery ? {
        actualHandoverDate: "", installationDate: "", commissionedDate: "", documentNo: "", documentDate: "", deliveryEvidence: "",
      } : {}),
    };
  });
}
