import applianceModels from "../../../../../scripts/demo/appliance-catalogue.json";
import type { SheetRow, WorkbookSheet } from "./spreadsheet";
import demoCatalog from "../../../../../scripts/demo/seller-catalog.json";

export const customerSiteColumns = ["customerCode", "customerName", "taxCode", "customerAddress", "siteCode", "siteName", "siteAddress", "contactCode", "contactName", "contactPosition", "contactPhone", "contactEmail", "handoverContact", "customerAdminName", "customerAdminEmail"];
export const equipmentColumns = ["batchCode", "documentNo", "documentDate", "deliveryMethod", "deliveryEvidence", "customerCode", "siteCode", "locationCode", "locationName", "locationPath", "manufacturerCode", "manufacturerName", "categoryCode", "categoryName", "modelCode", "modelName", "displayName", "serialNumber", "assetCode", "purchaseDate", "actualHandoverDate", "installationDate", "commissionedDate", "sellerHandoverStatus", "warrantySource", "policyCode", "policyVersion", "warrantyStatus", "maintenanceStatus"];
export const serviceTermColumns = ["batchCode", "manufacturerCode", "categoryCode", "modelCode", "startBasis", "firstDueDate", "countBasis", "policyCode", "policyVersion", "serviceType", "provider", "durationMonths", "effectiveDate", "endDate", "scope", "coveredCauses", "exclusions", "customerTerms", "maintenanceCount", "frequencyValue", "frequencyUnit", "fixedDates", "appendix"];
export const termGroups = [
  { type: "WARRANTY", prefix: "warranty", fields: ["startBasis", "provider", "durationMonths", "effectiveDate", "endDate", "scope", "coveredCauses", "exclusions", "customerTerms", "appendix"] },
  { type: "MAINTENANCE", prefix: "maintenance", fields: ["firstDueDate", "countBasis", "provider", "durationMonths", "effectiveDate", "endDate", "scope", "coveredCauses", "exclusions", "customerTerms", "maintenanceCount", "frequencyValue", "frequencyUnit", "fixedDates", "appendix"] },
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
        batchCode: `LO-DMX-${companyIndex + 1}`, customerCode: customer.customerCode, siteCode: customer.siteCode,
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
      scope: "Kiểm tra định kỳ", countBasis: "PER_EQUIPMENT", maintenanceCount: "2", frequencyValue: "6", frequencyUnit: "MONTH",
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
      const term = terms.rows.find(item => item.policyCode === row.policyCode && item.policyVersion === row.policyVersion && item.serviceType === type && ["batchCode", "manufacturerCode", "categoryCode", "modelCode"].every(field => !item[field] || item[field].toUpperCase() === row[field]?.toUpperCase()));
      return term ? fields.map(field => [termColumn(prefix, field), term[field] ?? ""]) : [];
    });
    return { ...customer, ...row, ...Object.fromEntries(values) };
  });
}

const serviceModelWarrantyColumns = ['manufacturerCode','manufacturerName','categoryCode','categoryName','modelCode','modelName','policyCode','policyVersion','warrantyStatus','startBasis','durationMonths','scope','coveredCauses','exclusions','customerTerms'];
/** File 1 contains model policies only; maintenance packages are authored in the UI. */
export function serviceCatalogueWorkbook(sample = false): WorkbookSheet[] {
  return [
    { name: 'Model và bảo hành', headers: serviceModelWarrantyColumns, rows: sample ? applianceModels : [] },
    { name: 'Hướng dẫn', headers: ['Bước', 'Nội dung'], rows: [
      { 'Bước': '1', 'Nội dung': 'Nhập file 01 trên trang Chính sách và gói dịch vụ: hãng → loại → model và bảo hành. Không nhập serial hoặc khách hàng.' },
      { 'Bước': '2', 'Nội dung': 'Chọn model và tự tạo gói bảo trì: thời hạn, chu kỳ, số lần, giá; kế hoạch chứa công việc/checklist theo từng kỳ.' },
      { 'Bước': '3', 'Nội dung': 'Sau khi tạo gói, dùng file 02 để nhập thiết bị đã bàn giao, khách hàng và mã/phiên bản gói đã chọn.' },
      { 'Bước': 'Lưu ý', 'Nội dung': 'Model và thời hạn trong mẫu là dữ liệu giả lập. Mỗi model chỉ có một dòng bảo hành hiện hành. Phiên bản mới không ghi đè quyền lợi đã chốt.' },
    ] },
  ];
}
/** File 2 references existing models and manually configured packages. */
export function serviceHandoverWorkbook(sample = false): WorkbookSheet[] {
  const customers = sample ? handoverWorkbook(true)[0].rows : [];
  const rows: SheetRow[] = sample ? customers.flatMap((customer, customerIndex) => Array.from({ length: 10 }, (_, i) => {
    const n = customerIndex * 10 + i, m = applianceModels[(customerIndex * 10 + (i >= 8 ? i - 8 : i)) % applianceModels.length];
    const cycle = n % 3 === 0 ? 3 : 6, withMaintenance = n % 5 !== 4;
    const shapes = [
      'BUILDING|A|Tòa nhà A>FLOOR|A-1|Tầng 1>AREA|A-1-SH|Khu sinh hoạt>ROOM|A-1-101|Phòng 101',
      'BUILDING|B|Tòa nhà B>ROOM|B-101|Phòng 101',
      'FLOOR|T2|Tầng 2>ROOM|T2-201|Phòng 201',
      'AREA|KT|Khu kỹ thuật', '', 'ROOM|P301|Phòng 301', 'BUILDING|C|Tòa nhà C', 'FLOOR|T3|Tầng 3',
    ];
    const locationPath = shapes[n % shapes.length], leaf = locationPath.split('>').at(-1)?.split('|');
    const date = n % 10 === 0 ? '2026-10-31' : '2026-11-10';
    return {
      ...Object.fromEntries(serviceModelWarrantyColumns.slice(0, 6).map(key => [key, m[key as keyof typeof m]])),
      batchCode: `DD26-KH${customerIndex + 1}-LO${i < 5 ? 1 : 2}`, documentNo: `BB-DD26-${customerIndex + 1}`,
      documentDate: date, deliveryMethod: n % 4 === 0 ? 'STORE' : 'CUSTOMER_SITE', deliveryEvidence: 'Chứng từ giả lập phục vụ demo',
      customerCode: customer.customerCode, siteCode: customer.siteCode,
      locationCode: leaf?.[1] ?? '', locationName: leaf?.[2] ?? '', locationPath,
      displayName: `${m.modelName} · Thiết bị ${n + 1}`, serialNumber: String(2601000 + n).padStart(12, '0'), assetCode: `DD26-${String(n + 1).padStart(4, '0')}`,
      purchaseDate: '2026-10-01', actualHandoverDate: date,
      installationDate: n % 4 === 0 ? '' : date, commissionedDate: n % 4 === 0 ? '' : date,
      sellerHandoverStatus: 'DELIVERED', warrantySource: 'CATALOGUE', policyCode: '', policyVersion: '', warrantyStatus: '',
      maintenanceStatus: withMaintenance ? 'YES' : 'NO', maintenancePackageCode: withMaintenance ? `BT-${m.modelCode}-${cycle}T` : '', maintenancePackageRevision: withMaintenance ? '1' : '',
    };
  })) : [];
  const headers = equipmentColumns.filter(key => !['policyCode', 'policyVersion', 'warrantyStatus'].includes(key));
  return [
    { name: 'Khách hàng và cơ sở', headers: customerSiteColumns, rows: customers },
    { name: 'Thiết bị bàn giao', headers: [...headers, 'maintenancePackageCode', 'maintenancePackageRevision'], rows },
    { name: 'Hướng dẫn', headers: ['Bước', 'Nội dung'], rows: [
      { 'Bước': '1', 'Nội dung': 'Nhập file 01 trước. Model trong file 02 phải có trong danh mục. Serial mới được ghi nhận ở lần bàn giao này.' },
      { 'Bước': '2', 'Nội dung': 'Mã gói BT-{modelCode}-3T hoặc BT-{modelCode}-6T phải được tạo cho đúng model trước khi nhập. Xóa mã và phiên bản nếu không chọn bảo trì.' },
      { 'Bước': '3', 'Nội dung': 'Gói mẫu có thời hạn 12 tháng: chu kỳ 3 tháng = 4 lần, giá 1.200.000 đ; 6 tháng = 2 lần, giá 600.000 đ. Đây là giá giả lập trọn gói cho một thiết bị.' },
      { 'Bước': '4', 'Nội dung': 'Tạo kế hoạch Cơ bản cho kỳ lẻ, Chuyên sâu cho kỳ chẵn, nhập checklist phù hợp model. Trang bảo trì sử dụng các kế hoạch này để lập lịch.' },
      { 'Bước': 'Vị trí', 'Nội dung': 'locationPath chỉ chứa cấp có dữ liệu, theo thứ tự BUILDING > FLOOR > AREA > ROOM; bỏ cấp trống, để trống toàn bộ nếu chỉ biết cơ sở.' },
    ] },
  ];
}
