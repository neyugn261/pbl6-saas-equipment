import type { SheetRow, WorkbookSheet } from "./spreadsheet";
import demoCatalog from "../../../../../scripts/demo/seller-catalog.json";

export const customerSiteColumns = ["customerCode", "customerName", "taxCode", "customerAddress", "siteCode", "siteName", "siteAddress", "contactCode", "contactName", "contactPosition", "contactPhone", "contactEmail", "handoverContact", "customerAdminName", "customerAdminEmail"];
export const equipmentColumns = ["documentNo", "documentDate", "deliveryMethod", "deliveryEvidence", "customerCode", "siteCode", "locationCode", "locationName", "locationPath", "manufacturerCode", "manufacturerName", "categoryCode", "categoryName", "modelCode", "modelName", "displayName", "serialNumber", "assetCode", "purchaseDate", "actualHandoverDate", "installationDate", "commissionedDate", "sellerHandoverStatus", "warrantySource", "policyCode", "policyVersion", "warrantyStatus", "maintenanceStatus"];
export const serviceTermColumns = ["policyCode", "policyVersion", "serviceType", "provider", "durationMonths", "effectiveDate", "endDate", "scope", "coveredCauses", "exclusions", "customerTerms", "maintenanceCount", "frequencyValue", "frequencyUnit", "fixedDates", "appendix"];
export const termGroups = [
  { type: "WARRANTY", prefix: "warranty", fields: ["provider", "durationMonths", "effectiveDate", "endDate", "scope", "coveredCauses", "exclusions", "customerTerms", "appendix"] },
  { type: "MAINTENANCE", prefix: "maintenance", fields: ["provider", "durationMonths", "effectiveDate", "endDate", "scope", "coveredCauses", "exclusions", "customerTerms", "maintenanceCount", "frequencyValue", "frequencyUnit", "fixedDates", "appendix"] },
];
export const termColumn = (prefix: string, field: string) =>
  field.startsWith(prefix) ? field : prefix + field[0].toUpperCase() + field.slice(1);
export const csvColumns = [...new Set([
  ...customerSiteColumns, ...equipmentColumns,
  ...termGroups.flatMap(({ prefix, fields }) => fields.map(field => termColumn(prefix, field))),
])];
const demoCompanies = [
  ["Thiết bị An Phát", "Văn phòng Đà Nẵng", "Nguyễn An", "Đà Nẵng"],
  ["Cơ điện Sao Mai", "Xưởng lắp ráp", "Trần Bình", "Hà Nội"],
  ["Kỹ thuật Hoàng Gia", "Trung tâm kỹ thuật", "Lê Chi", "Hải Phòng"],
  ["Dịch vụ Phú An", "Cơ sở vận hành", "Phạm Dũng", "TP. Hồ Chí Minh"],
  ["Công nghệ Tân Việt", "Xưởng kiểm tra thiết bị", "Võ Giang", "Cần Thơ"],
];

const demoLocations = [
  ["P-101", "Phòng họp 101", "BUILDING|A|Tòa nhà A>FLOOR|A-T1|Tầng 1"],
  ["P-102", "Phòng trực 102", "BUILDING|A|Tòa nhà A>FLOOR|A-T1|Tầng 1>AREA|A-KT|Khu kỹ thuật"],
  ["P-201", "Phòng đào tạo 201", "BUILDING|A|Tòa nhà A>FLOOR|A-T2|Tầng 2"],
  ["P-202", "Phòng nghỉ 202", "BUILDING|A|Tòa nhà A>FLOOR|A-T2|Tầng 2>AREA|A-SH|Khu sinh hoạt"],
  ["P-203", "Phòng vận hành 203", "BUILDING|A|Tòa nhà A>FLOOR|A-T2|Tầng 2>AREA|A-SH|Khu sinh hoạt"],
];

export function handoverWorkbook(withSample = false): WorkbookSheet[] {
  if (!withSample) return [
    { name: "Khách hàng và cơ sở", headers: customerSiteColumns, rows: [] },
    { name: "Thiết bị bàn giao", headers: equipmentColumns, rows: [] },
    { name: "Điều khoản dịch vụ", headers: serviceTermColumns, rows: [] },
  ];
  const customers = demoCompanies.map(([company, siteName, contactName, city], index) => {
    const customerCode = `DMX-KH-0${index + 1}`;
    const email = `demo-company-${index + 1}@example.test`;
    return {
      customerCode, customerName: `Công ty ${company} (mẫu)`, customerAddress: city,
      siteCode: `${customerCode}-CS-01`,
      siteName, siteAddress: `Khu kỹ thuật, ${city}`,
      contactCode: "LH-01", contactName, contactPosition: "Phụ trách thiết bị",
      contactPhone: `090000005${index + 1}`, contactEmail: email, handoverContact: "YES",
      customerAdminName: contactName, customerAdminEmail: email,
    };
  });
  const equipment: SheetRow[] = customers.flatMap((customer, companyIndex) =>
    Array.from({ length: 10 }, (_, index) => {
      const model = demoCatalog[(companyIndex * 10 + index) % demoCatalog.length];
      const number = companyIndex * 10 + index + 1;
      const customerSite = model.categoryCode === "CAT-MAY-LANH" || index % 2 === 0;
      const withMaintenance = model.categoryCode === "CAT-MAY-LANH";
      const [locationCode, locationName, parents] = demoLocations[Math.floor(index / 2)];
      return {
        customerCode: customer.customerCode, siteCode: customer.siteCode,
        documentNo: `DMX-BG-0${companyIndex + 1}-${customerSite ? "CS" : "CH"}`,
        documentDate: "2026-11-10", deliveryMethod: customerSite ? "CUSTOMER_SITE" : "STORE",
        deliveryEvidence: "Chứng từ minh họa dùng cho dữ liệu mẫu",
        locationCode, locationName, locationPath: `${parents}>ROOM|${locationCode}|${locationName}`,
        manufacturerCode: model.manufacturerCode, manufacturerName: model.manufacturer,
        categoryCode: model.categoryCode, categoryName: model.category,
        modelCode: model.modelCode, modelName: model.name, displayName: `${model.name} · Mẫu ${number}`,
        serialNumber: String(1000 + number).padStart(12, "0"), assetCode: `DMX-TS-${String(number).padStart(4, "0")}`,
        purchaseDate: "2026-11-01", actualHandoverDate: "2026-11-10",
        installationDate: customerSite ? "2026-11-11" : "", commissionedDate: customerSite ? "2026-11-12" : "",
        sellerHandoverStatus: "DELIVERED", warrantySource: "FILE",
        policyCode: `DMX-BH-${model.modelCode}`, policyVersion: "1",
        warrantyStatus: "YES", maintenanceStatus: withMaintenance ? "YES" : "NO",
      };
    }),
  );
  const terms: SheetRow[] = demoCatalog.flatMap(model => {
    const policyCode = `DMX-BH-${model.modelCode}`;
    const warranty: SheetRow = {
      policyCode, policyVersion: "1", serviceType: "WARRANTY", provider: "Bên bán (dữ liệu mẫu)",
      durationMonths: String(model.durationMonths), scope: model.coverage,
      coveredCauses: "Lỗi kỹ thuật do sản xuất", exclusions: "Hư hỏng do sử dụng sai hướng dẫn hoặc tác động bên ngoài",
      customerTerms: "Tính từ ngày bàn giao thực tế. Đối chiếu số sê-ri và chứng từ khi tiếp nhận bảo hành.",
    };
    if (model.categoryCode !== "CAT-MAY-LANH") return [warranty];
    return [warranty, {
      policyCode, policyVersion: "1", serviceType: "MAINTENANCE", provider: "Bên bán (dữ liệu mẫu)",
      scope: "Kiểm tra định kỳ", maintenanceCount: "2", frequencyValue: "6", frequencyUnit: "MONTH",
      effectiveDate: "2026-11-10", endDate: "2027-11-10", fixedDates: "2027-05-10;2027-11-10",
      customerTerms: "Hai lần theo lịch cam kết", appendix: "MAU-PL-01",
    }];
  });
  return [
    { name: "Khách hàng và cơ sở", headers: customerSiteColumns, rows: customers },
    { name: "Thiết bị bàn giao", headers: equipmentColumns, rows: equipment },
    { name: "Điều khoản dịch vụ", headers: serviceTermColumns, rows: terms },
  ];
}

export function handoverCsvRows([customers, equipment, terms]: WorkbookSheet[]): SheetRow[] {
  return equipment.rows.map(row => {
    const customer = customers.rows.find(item => item.customerCode === row.customerCode && item.siteCode === row.siteCode);
    const values = termGroups.flatMap(({ type, prefix, fields }) => {
      const term = terms.rows.find(item => item.policyCode === row.policyCode && item.policyVersion === row.policyVersion && item.serviceType === type);
      return term ? fields.map(field => [termColumn(prefix, field), term[field] ?? ""]) : [];
    });
    return { ...customer, ...row, ...Object.fromEntries(values) };
  });
}
