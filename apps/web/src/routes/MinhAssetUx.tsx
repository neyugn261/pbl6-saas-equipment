import { SellerAccountTasks } from './SellerIntakePanel';
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { bases } from "../api/config";
import { getSessionGeneration, useSession } from "../auth/session";
import { DirectoryPicker, SetupPage } from "./registration-shared";
import { useDirectory, errorText } from "./registration-data";
import type { Page } from "../types/domain";
import { locationOptions } from '../display-names';
import { workbookSourceRow, downloadBlob, makeXlsxWorkbook, mapImportRows, parseCsvFile, parseXlsx, parseXlsxWorkbook, type SheetRow, type WorkbookSheet } from '../features/equipment/spreadsheet';
import "./minh-asset-ux.css";

type BulkResult = {
  id: string;
  status: string;
  rows?: Preview["rows"];
  registrations: {
    id: string;
    equipmentId: string;
    status: string;
    equipmentSummary?: {
      assetCode: string;
      serialNumber: string;
      displayName: string | null;
    };
  }[];
};
type RowIssue = { sheet: string; row: number; column: string; message: string; suggestion: string };
type Preview = {
  valid: boolean;
  count: number;
  rows: { row: number; valid: boolean; classification?: string; sheet?: string; column?: string; suggestion?: string; message?: string; issues?: RowIssue[] }[];
};
type BulkCommand = { key: string; body: unknown; errors?: Preview["rows"] };
type BusinessWorkbook = Record<string, SheetRow[]>;
type OrgLookups = {
  customers: { id: string; code: string; name: string; address?: string | null; status: string }[];
  sites: { id: string; customerId: string; customerCode: string; code: string; name?: string; address?: string; status: string }[];
  locations: { id: string; customerCode: string; siteCode: string; code: string | null; status: string }[];
  contacts: { id: string; customerId: string; customerCode: string; code: string | null; name?: string; email?: string | null; phone?: string | null; customerSiteId?: string | null; status?: string }[];
};
type EquipmentModelRef = { id: string; manufacturer: string; manufacturerCode?: string | null; modelCode: string; category?: string | null; categoryCode?: string | null; status: string };
type PreparedWorkbookRow = {
  source: SheetRow;
  row: number;
  customerId?: string;
  siteId?: string;
  locationId?: string;
  modelId?: string;
  warranty: Record<string, unknown>;
  maintenance: Record<string, unknown>;
  serviceCommitment: Record<string, unknown>;
  errors: string[];
  classification?: string;
};
const sample =
  "modelId,assetCode,serialNumber,displayName,customerSiteId,locationId,purchaseDate,handoverDate\n, MAY-001,SERIAL-001,Máy thứ nhất,,,,\n, MAY-002,SERIAL-002,Máy thứ hai,,,,\n";

const customerSiteColumns = ["customerCode", "customerName", "taxCode", "customerAddress", "siteCode", "siteName", "siteAddress", "contactCode", "contactName", "contactPosition", "contactPhone", "contactEmail", "handoverContact"];
const equipmentColumns = ["documentNo", "documentDate", "deliveryMethod", "deliveryEvidence", "customerCode", "siteCode", "locationCode", "locationName", "manufacturerCode", "manufacturerName", "categoryCode", "categoryName", "modelCode", "modelName", "serialNumber", "assetCode", "purchaseDate", "actualHandoverDate", "policyCode", "policyVersion", "warrantyStatus", "maintenanceStatus"];
const serviceTermColumns = ["policyCode", "policyVersion", "serviceType", "provider", "durationMonths", "effectiveDate", "endDate", "scope", "coveredCauses", "exclusions", "customerTerms", "maintenanceCount", "frequencyValue", "frequencyUnit", "fixedDates", "appendix"];
function handoverWorkbook(example: boolean): WorkbookSheet[] {
  return [
    { name: "Khách hàng và cơ sở", headers: customerSiteColumns, rows: example ? [
      { customerCode: "KH-0001", customerName: "Công ty Thiết bị An Phát", taxCode: "0310000001", customerAddress: "Quận 1, TP. Hồ Chí Minh", siteCode: "CS-0001", siteName: "Nhà máy Bình Dương", siteAddress: "KCN Sóng Thần, Bình Dương", contactCode: "LH-0001", contactName: "Nguyễn An", contactPosition: "Quản lý thiết bị", contactPhone: "0900000001", contactEmail: "an@example.test", handoverContact: "YES" },
      { customerCode: "KH-0001", customerName: "Công ty Thiết bị An Phát", taxCode: "0310000001", customerAddress: "Quận 1, TP. Hồ Chí Minh", siteCode: "CS-0002", siteName: "Văn phòng Hà Nội", siteAddress: "Cầu Giấy, Hà Nội", contactCode: "LH-0002", contactName: "Trần Bình", contactPosition: "Hành chính", contactPhone: "0900000002", contactEmail: "binh@example.test", handoverContact: "NO" },
      { customerCode: "KH-0002", customerName: "Công ty Cơ điện Sao Mai", taxCode: "0100000002", customerAddress: "Hai Bà Trưng, Hà Nội", siteCode: "CS-0003", siteName: "Xưởng lắp ráp", siteAddress: "Long Biên, Hà Nội", contactCode: "LH-0003", contactName: "Lê Chi", contactPosition: "Trưởng ca", contactPhone: "0900000003", contactEmail: "chi@example.test", handoverContact: "YES" },
    ] : [] },
    { name: "Thiết bị bàn giao", headers: equipmentColumns, rows: example ? [
      { documentNo: "BB-0001", documentDate: "2026-11-01", deliveryMethod: "CUSTOMER_SITE", deliveryEvidence: "Nghiệm thu tại cơ sở", customerCode: "KH-0001", siteCode: "CS-0001", locationCode: "VT-0001", locationName: "Dây chuyền A", manufacturerCode: "APPLE", manufacturerName: "Apple", categoryCode: "PHONE", categoryName: "Điện thoại", modelCode: "IPH15", modelName: "iPhone 15", serialNumber: "000000000001", assetCode: "TS-0001", purchaseDate: "2026-10-15", actualHandoverDate: "2026-11-01", policyCode: "BH-24T", policyVersion: "2", warrantyStatus: "YES", maintenanceStatus: "NO" },
      { documentNo: "BB-0001", documentDate: "2026-11-01", deliveryMethod: "CUSTOMER_SITE", deliveryEvidence: "Nghiệm thu tại cơ sở", customerCode: "KH-0001", siteCode: "CS-0001", locationCode: "VT-0001", locationName: "Dây chuyền A", manufacturerCode: "APPLE", manufacturerName: "Apple", categoryCode: "PHONE", categoryName: "Điện thoại", modelCode: "IPH15", modelName: "iPhone 15", serialNumber: "000000000002", assetCode: "TS-0002", purchaseDate: "2026-10-15", actualHandoverDate: "2026-11-01", policyCode: "BH-12T-BT-1L", policyVersion: "1", warrantyStatus: "YES", maintenanceStatus: "YES" },
      { documentNo: "BB-0002", documentDate: "2026-11-03", deliveryMethod: "STORE", deliveryEvidence: "Biên bản ký sẵn BB-0002", customerCode: "KH-0002", siteCode: "CS-0003", locationCode: "", locationName: "", manufacturerCode: "APPLE", manufacturerName: "Apple", categoryCode: "PHONE", categoryName: "Điện thoại", modelCode: "IPH15", modelName: "iPhone 15", serialNumber: "000000000003", assetCode: "TS-0003", purchaseDate: "2026-10-20", actualHandoverDate: "2026-11-03", policyCode: "NO-SERVICE", policyVersion: "1", warrantyStatus: "NO", maintenanceStatus: "NO" },
    ] : [] },
    { name: "Điều khoản dịch vụ", headers: serviceTermColumns, rows: example ? [
      { policyCode: "BH-24T", policyVersion: "2", serviceType: "WARRANTY", provider: "Bên bán", durationMonths: "24", effectiveDate: "", endDate: "", scope: "Lỗi thiết bị do nhà sản xuất", coveredCauses: "Lỗi linh kiện", exclusions: "Hư hỏng do va đập", customerTerms: "Tiếp nhận theo quy định bảo hành", maintenanceCount: "", frequencyValue: "", frequencyUnit: "", fixedDates: "", appendix: "" },
      { policyCode: "BH-12T-BT-1L", policyVersion: "1", serviceType: "WARRANTY", provider: "Bên bán", durationMonths: "12", effectiveDate: "", endDate: "", scope: "Lỗi thiết bị do nhà sản xuất", coveredCauses: "Lỗi linh kiện", exclusions: "Hư hỏng do va đập", customerTerms: "Điều khoản riêng theo chứng từ BB-0001", maintenanceCount: "", frequencyValue: "", frequencyUnit: "", fixedDates: "", appendix: "" },
      { policyCode: "BH-12T-BT-1L", policyVersion: "1", serviceType: "MAINTENANCE", provider: "Bên bán", durationMonths: "", effectiveDate: "", endDate: "", scope: "Kiểm tra định kỳ", coveredCauses: "", exclusions: "", customerTerms: "01 lần trong năm đầu", maintenanceCount: "1", frequencyValue: "12", frequencyUnit: "MONTH", fixedDates: "", appendix: "" },
      { policyCode: "NO-SERVICE", policyVersion: "1", serviceType: "NONE", provider: "", durationMonths: "", effectiveDate: "", endDate: "", scope: "Không kèm dịch vụ", coveredCauses: "", exclusions: "", customerTerms: "Không có bảo hành hoặc bảo trì", maintenanceCount: "", frequencyValue: "", frequencyUnit: "", fixedDates: "", appendix: "" },
    ] : [] },
  ];
}

function downloadHandoverWorkbook(example: boolean) {
  const bytes = makeXlsxWorkbook(handoverWorkbook(example));
  downloadBlob(new Blob([bytes.buffer as ArrayBuffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), example ? "mau-ban-giao-thiet-bi.xlsx" : "mau-nhap-ban-giao.xlsx");
}

const textField = (row: SheetRow, field: string) => String(row[field] ?? "").trim();
const keyOf = (...parts: string[]) => parts.map(part => part.trim()).join("\u0000");
const addCalendarMonths = (dateText: string, months: number) => {
  const [year, month, day] = dateText.split("-").map(Number);
  const targetMonth = month - 1 + months;
  const first = new Date(Date.UTC(year, targetMonth, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(day, lastDay))).toISOString().slice(0, 10);
};

async function lookupWorkbookOrganizations(workbook: BusinessWorkbook): Promise<OrgLookups> {
  const customerRows = workbook["Khách hàng và cơ sở"] ?? [];
  const equipmentRows = workbook["Thiết bị bàn giao"] ?? [];
  const unique = (values: string[]) => [...new Set(values.filter(Boolean))];
  const body = {
    customerCodes: unique([...customerRows.map(row => textField(row, "customerCode")), ...equipmentRows.map(row => textField(row, "customerCode"))]),
    sites: unique([...customerRows, ...equipmentRows].map(row => keyOf(textField(row, "customerCode"), textField(row, "siteCode"))))
      .map(key => { const [customerCode, code] = key.split("\u0000"); return { customerCode, code }; }),
    locations: unique(equipmentRows.filter(row => textField(row, "locationCode")).map(row => keyOf(textField(row, "customerCode"), textField(row, "siteCode"), textField(row, "locationCode"))))
      .map(key => { const [customerCode, code, locationCode] = key.split("\u0000"); return { customerCode, code, locationCode }; }),
    contacts: unique(customerRows.filter(row => textField(row, "contactCode")).map(row => keyOf(textField(row, "customerCode"), textField(row, "contactCode"))))
      .map(key => { const [customerCode, code] = key.split("\u0000"); return { customerCode, code }; }),
  };
  return api.organization<OrgLookups>("/lookups/batch", { method: "POST", body: Object.fromEntries(Object.entries(body).filter(([, values]) => values.length)) });
}

async function listActiveModels(): Promise<EquipmentModelRef[]> {
  const result: EquipmentModelRef[] = [];
  for (let page = 1; page <= 50; page++) {
    const response = await api.asset<Page<EquipmentModelRef>>(`/equipment-models?status=ACTIVE&page=${page}&pageSize=100`);
    result.push(...response.items);
    if (result.length >= response.total) return result;
  }
  throw new Error("Danh mục Model vượt quá giới hạn an toàn khi đối chiếu; hãy lọc file hoặc nhờ quản trị viên kiểm tra danh mục.");
}

function makeWorkbookServiceChoices(equipment: SheetRow, terms: SheetRow[]) {
  const code = textField(equipment, "policyCode"), version = textField(equipment, "policyVersion");
  const findTerm = (type: string) => terms.filter(row => textField(row, "policyCode") === code && textField(row, "policyVersion") === version && textField(row, "serviceType").toUpperCase() === type);
  const warrantyStatus = (textField(equipment, "warrantyStatus") || "UNKNOWN").toUpperCase();
  const maintenanceStatus = (textField(equipment, "maintenanceStatus") || "UNKNOWN").toUpperCase();
  const warrantyTerms = findTerm("WARRANTY"), maintenanceTerms = findTerm("MAINTENANCE");
  const warrantyTerm = warrantyTerms.length === 1 ? warrantyTerms[0] : null;
  const maintenanceTerm = maintenanceTerms.length === 1 ? maintenanceTerms[0] : null;
  const handoverDate = textField(equipment, "actualHandoverDate");
  let warranty: Record<string, unknown> = { mode: "UNCONFIRMED" };
  if (warrantyStatus === "NO") warranty = { mode: "NONE", reason: "Bên bán xác nhận hồ sơ không kèm bảo hành." };
  if (warrantyStatus === "YES" && warrantyTerm) {
    const startDate = textField(warrantyTerm, "effectiveDate") || handoverDate;
    const durationMonths = Number(textField(warrantyTerm, "durationMonths"));
    const endDate = textField(warrantyTerm, "endDate") || (startDate && Number.isInteger(durationMonths) && durationMonths > 0 ? addCalendarMonths(startDate, durationMonths) : "");
    if (startDate && endDate) warranty = {
      mode: "CREATE", startDate, endDate,
      warrantyType: "SELLER_COMMITMENT",
      terms: [textField(warrantyTerm, "scope"), textField(warrantyTerm, "coveredCauses") && `Nguyên nhân được bảo hành: ${textField(warrantyTerm, "coveredCauses")}`, textField(warrantyTerm, "exclusions") && `Loại trừ: ${textField(warrantyTerm, "exclusions")}`, textField(warrantyTerm, "customerTerms")].filter(Boolean).join("\n"),
    };
  }
  // Maintenance is retained as a per-serial commitment snapshot. Khương's
  // planner owns creating a bounded schedule from count/fixed-date terms.
  const maintenance = maintenanceStatus === "NO"
    ? { mode: "NONE", reason: "Bên bán xác nhận hồ sơ không kèm bảo trì." }
    : { mode: "UNCONFIRMED" };
  const commitment = {
    source: "SELLER_WORKBOOK",
    ...(textField(equipment, "documentNo") ? { documentNo: textField(equipment, "documentNo") } : {}),
    ...(textField(equipment, "documentDate") ? { documentDate: textField(equipment, "documentDate") } : {}),
    ...(textField(equipment, "deliveryEvidence") ? { deliveryEvidence: textField(equipment, "deliveryEvidence") } : {}),
    ...(code ? { policyCode: code } : {}), ...(version ? { policyVersion: version } : {}),
    warranty: { status: warrantyStatus, ...(warrantyTerm ? { snapshot: warrantyTerm } : {}) },
    maintenance: { status: maintenanceStatus, ...(maintenanceTerm ? { snapshot: maintenanceTerm } : {}) },
  };
  return { warranty, maintenance, commitment, warrantyStatus, maintenanceStatus, warrantyTerm, maintenanceTerm, warrantyTermCount: warrantyTerms.length, maintenanceTermCount: maintenanceTerms.length };
}
export function BulkHandoverPage() {
  const { profile } = useSession();
  return (
    <BulkHandoverForm
      key={`${getSessionGeneration()}:${profile?.id}`}
      storageKey={`pbl6.registration.bulk.${profile?.tenantId}.${profile?.id}`}
    />
  );
}
function BulkHandoverForm({ storageKey }: { storageKey: string }) {
  const generation = getSessionGeneration();
  const pending = useRef(false);
  const pendingErrors = useRef<Preview["rows"]>([]);
  const fileRead = useRef(0);
  const [saved] = useState(() => {
    try {
      const text = sessionStorage.getItem(storageKey);
      if (!text) return { command: null, error: "" };
      const command = JSON.parse(text) as BulkCommand;
      if (!command.key || !command.body) throw new Error("Invalid saved batch");
      return { command, error: "" };
    } catch {
      return {
        command: null,
        error:
          "Không đọc được dữ liệu phục hồi. Kiểm tra danh sách hồ sơ trước khi tạo lô mới.",
      };
    }
  });
  const [customerId, setCustomer] = useState(""),
    [customerSiteId, setSite] = useState(""),
    [modelId, setModel] = useState("");
  const [defaultLocationId, setLocation] = useState('');
  const locations = useDirectory<{ id: string; name: string; parentId?: string | null; customerSiteId?: string }[]>('organization', customerSiteId ? `/sites/${customerSiteId}/locations` : null);
  const [deliveryMethod, setMethod] = useState("CUSTOMER_SITE"),
    [csv, setCsv] = useState("");
  const [fileRows, setFileRows] = useState<SheetRow[] | null>(null),
    [importFileName, setImportFileName] = useState("");
  const [businessWorkbook, setBusinessWorkbook] = useState<BusinessWorkbook | null>(null);
  const [preparedWorkbookRows, setPreparedWorkbookRows] = useState<PreparedWorkbookRow[] | null>(null);
  const importFields = ['modelId', 'assetCode', 'serialNumber', 'displayName', 'customerSiteId', 'locationId', 'purchaseDate', 'handoverDate'];
  const fieldLabels: Record<string, string> = { modelId: 'Model', assetCode: 'Mã thiết bị', serialNumber: 'Số sê-ri', displayName: 'Tên máy', customerSiteId: 'Cơ sở lắp đặt', locationId: 'Vị trí chi tiết', purchaseDate: 'Ngày mua', handoverDate: 'Ngày bàn giao' };
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});
  const mappedRows = fileRows ? mapImportRows(fileRows, columnMap, importFileName.toLowerCase().endsWith('.xlsx')) : null;
  const [preview, setPreview] = useState<Preview | null>(null),
    [result, setResult] = useState<BulkResult | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(saved.error),
    [locked, setLocked] = useState(!!saved.command || !!saved.error);
  const [command, setCommand] = useState<BulkCommand | null>(
    saved.command,
  );
  function invalidate() {
    setPreview(null);
    setPreparedWorkbookRows(null);
    setError("");
  }

  async function inspectBusinessWorkbook(workbook: BusinessWorkbook) {
    const customers = workbook["Khách hàng và cơ sở"] ?? [];
    const equipmentRows = workbook["Thiết bị bàn giao"] ?? [];
    const terms = workbook["Điều khoản dịch vụ"] ?? [];
    if (!equipmentRows.length || equipmentRows.length > 2000) throw new Error("Sheet Thiết bị bàn giao cần có từ 1 đến 2.000 dòng.");
    const customerLookup = await lookupWorkbookOrganizations(workbook);
    const models = await listActiveModels();
    const customerDefs = new Map<string, SheetRow>();
    const siteDefs = new Map<string, SheetRow>();
    const declarationErrors = new Map<string, string[]>();
    for (const [index, row] of customers.entries()) {
      const customerCode = textField(row, "customerCode"), siteCode = textField(row, "siteCode");
      const key = keyOf(customerCode, siteCode), errors: string[] = [];
      const at = `Khách hàng và cơ sở · dòng ${workbookSourceRow(row, index)} · cột `;
      for (const field of ['customerCode', 'customerName', 'siteCode', 'siteName', 'siteAddress']) {
        if (!textField(row, field)) errors.push(`${at}${field}: bổ sung thông tin bắt buộc.`);
      }
      const previous = customerDefs.get(customerCode);
      if (previous && textField(previous, "customerName") !== textField(row, "customerName")) {
        for (const other of customers.filter(item => textField(item, 'customerCode') === customerCode)) {
          const otherKey = keyOf(customerCode, textField(other, 'siteCode'));
          declarationErrors.set(otherKey, [...(declarationErrors.get(otherKey) ?? []), `${at}customerName: CONFLICT; thống nhất tên cho cùng mã khách.`]);
        }
        errors.push(`${at}customerName: CONFLICT; thống nhất tên cho cùng mã khách.`);
      }
      customerDefs.set(customerCode, row);
      const priorSite = siteDefs.get(key);
      if (priorSite && ['siteName', 'siteAddress'].some(field => textField(priorSite, field) !== textField(row, field))) errors.push(`${at}siteCode: CONFLICT; thống nhất thông tin cơ sở.`);
      siteDefs.set(key, row);
      if (textField(row, 'contactName') && !textField(row, 'contactCode')) errors.push(`${at}contactCode: bổ sung mã liên hệ ổn định để gửi lại an toàn.`);
      declarationErrors.set(key, [...(declarationErrors.get(key) ?? []), ...errors]);
    }
    const contactsByKey = new Map<string, SheetRow[]>();
    for (const row of customers) {
      if (!textField(row, 'contactCode')) continue;
      const key = keyOf(textField(row, 'customerCode'), textField(row, 'contactCode'));
      contactsByKey.set(key, [...(contactsByKey.get(key) ?? []), row]);
    }
    for (const definitions of contactsByKey.values()) {
      const signatures = new Set(definitions.map(row => keyOf(...['siteCode', 'contactName', 'contactEmail', 'contactPhone'].map(field => textField(row, field)))));
      if (signatures.size <= 1) continue;
      for (const row of definitions) {
        const key = keyOf(textField(row, 'customerCode'), textField(row, 'siteCode'));
        declarationErrors.set(key, [...(declarationErrors.get(key) ?? []), `Khách hàng và cơ sở · dòng ${workbookSourceRow(row, customers.indexOf(row))} · cột contactCode,contactName: CONFLICT; thống nhất thông tin cho cùng mã liên hệ.`]);
      }
    }
    const customerByCode = new Map(customerLookup.customers.map(row => [keyOf(row.code), row]));
    const siteByCode = new Map(customerLookup.sites.map(row => [keyOf(row.customerCode, row.code), row]));
    const locationByCode = new Map(customerLookup.locations.map(row => [keyOf(row.customerCode, row.siteCode, row.code ?? ""), row]));
    const identityGroups = new Map<string, Set<string>>();
    for (const row of equipmentRows) {
      const identity = keyOf(...['customerCode', 'siteCode', 'locationCode', 'manufacturerCode', 'categoryCode', 'modelCode', 'assetCode', 'serialNumber', 'policyCode', 'policyVersion', 'warrantyStatus', 'maintenanceStatus'].map(field => textField(row, field)));
      for (const key of [keyOf('asset', textField(row, 'assetCode')).toLowerCase(), keyOf('serial', ...['manufacturerCode', 'categoryCode', 'modelCode', 'serialNumber'].map(field => textField(row, field))).toLowerCase()]) {
        const group = identityGroups.get(key) ?? new Set<string>(); group.add(identity); identityGroups.set(key, group);
      }
    }
    const seenAsset = new Set<string>(), seenSerial = new Set<string>();
    const prepared: PreparedWorkbookRow[] = [];
    for (const [index, row] of equipmentRows.entries()) {
      const errors: string[] = [];
      const customerCode = textField(row, "customerCode"), siteCode = textField(row, "siteCode");
      errors.push(...(declarationErrors.get(keyOf(customerCode, siteCode)) ?? []));
      const manufacturerCode = textField(row, "manufacturerCode"), categoryCode = textField(row, "categoryCode"), modelCode = textField(row, "modelCode");
      const assetCode = textField(row, "assetCode"), serialNumber = textField(row, "serialNumber");
      const deliveryMethod = textField(row, "deliveryMethod").toUpperCase();
      for (const field of ['customerCode', 'siteCode', 'manufacturerCode', 'categoryCode', 'modelCode', 'assetCode', 'serialNumber']) {
        if (!textField(row, field)) errors.push(`${field}: bổ sung mã bắt buộc.`);
      }
      if (!siteDefs.has(keyOf(customerCode, siteCode))) errors.push("Không tìm thấy khai báo khách và cơ sở tương ứng trong sheet Khách hàng và cơ sở.");
      if (!['STORE', 'CUSTOMER_SITE'].includes(deliveryMethod)) errors.push("deliveryMethod phải là STORE hoặc CUSTOMER_SITE.");
      for (const field of ['documentDate', 'purchaseDate', 'actualHandoverDate']) {
        const value = textField(row, field);
        if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) errors.push(`${field} phải theo YYYY-MM-DD.`);
      }
      const modelMatches = models.filter(model => model.modelCode === modelCode && model.manufacturerCode === manufacturerCode && model.categoryCode === categoryCode);
      if (modelMatches.length !== 1) errors.push(modelMatches.length ? "Mã hãng/loại/model không duy nhất; cần đối chiếu catalog." : "Không tìm thấy đúng mã hãng/loại/model đang hoạt động trong tenant.");
      const cRow = customers.find(candidate => textField(candidate, "customerCode") === customerCode);
      const customer = customerByCode.get(keyOf(customerCode));
      if (customer && cRow && customer.name !== textField(cRow, 'customerName')) errors.push('customerName: CONFLICT; mã khách đã có tên khác trong Organization.');
      if (customer && customer.status !== 'ACTIVE') errors.push("Khách hàng đã ngừng hoạt động.");
      if (!customer && !cRow) errors.push("Khách chưa có trong Organization và thiếu dữ liệu để tạo mới.");
      const site = siteByCode.get(keyOf(customerCode, siteCode));
      if (site && site.status !== 'ACTIVE') errors.push("Cơ sở đã ngừng hoạt động.");
      const locationCode = textField(row, "locationCode");
      if (locationCode && !textField(row, "locationName")) errors.push("Có locationCode nhưng thiếu locationName.");
      const location = locationCode ? locationByCode.get(keyOf(customerCode, siteCode, locationCode)) : undefined;
      let service: ReturnType<typeof makeWorkbookServiceChoices>;
      try { service = makeWorkbookServiceChoices(row, terms); }
      catch {
        const termIndex = terms.findIndex(term => textField(term, 'policyCode') === textField(row, 'policyCode') && textField(term, 'policyVersion') === textField(row, 'policyVersion') && textField(term, 'serviceType') === 'WARRANTY');
        errors.push(`Điều khoản dịch vụ · dòng ${termIndex >= 0 ? workbookSourceRow(terms[termIndex], termIndex) : 2} · cột effectiveDate,endDate,durationMonths: sửa ngày hoặc thời hạn hợp lệ.`);
        service = makeWorkbookServiceChoices({ ...row, warrantyStatus: 'UNKNOWN', maintenanceStatus: 'UNKNOWN' }, []);
      }
      if (!['YES', 'NO', 'UNKNOWN'].includes(service.warrantyStatus)) errors.push("warrantyStatus phải là YES, NO hoặc UNKNOWN.");
      if (!['YES', 'NO', 'UNKNOWN'].includes(service.maintenanceStatus)) errors.push("maintenanceStatus phải là YES, NO hoặc UNKNOWN.");
      if (service.warrantyStatus === 'YES' && service.warrantyTermCount !== 1) errors.push("Cần đúng một điều khoản WARRANTY khớp policyCode và policyVersion.");
      if (service.maintenanceStatus === 'YES' && service.maintenanceTermCount !== 1) errors.push("policyCode,policyVersion: cần đúng một điều khoản MAINTENANCE; đối chiếu sheet Điều khoản dịch vụ.");
      if (service.warrantyStatus === 'YES' && service.warranty.mode !== 'CREATE') errors.push("Điều khoản bảo hành thiếu ngày hiệu lực hoặc hạn kết thúc hợp lệ.");
      const assetKey = keyOf(assetCode).toLowerCase(), serialKey = keyOf(modelMatches[0]?.id ?? keyOf(manufacturerCode, categoryCode, modelCode), serialNumber).toLowerCase();
      if ((identityGroups.get(keyOf('asset', assetCode).toLowerCase())?.size ?? 0) > 1 || (identityGroups.get(keyOf('serial', manufacturerCode, categoryCode, modelCode, serialNumber).toLowerCase())?.size ?? 0) > 1) errors.push('assetCode,modelCode,serialNumber,customerCode: CONFLICT; định danh máy có nhiều chủ sở hữu hoặc nội dung khác nhau trong workbook.');
      if (seenAsset.has(assetKey) || seenSerial.has(serialKey)) errors.push("Trùng mã tài sản hoặc model + serial trong workbook.");
      seenAsset.add(assetKey); seenSerial.add(serialKey);
      prepared.push({
        source: row,
        row: workbookSourceRow(row, index),
        ...(customer?.id ? { customerId: customer.id } : {}),
        ...(site?.id ? { siteId: site.id } : {}),
        ...(location?.id ? { locationId: location.id } : {}),
        ...(modelMatches.length === 1 ? { modelId: modelMatches[0].id } : {}),
        warranty: service.warranty,
        maintenance: service.maintenance,
        serviceCommitment: service.commitment,
        errors,
        classification: errors.some(error => error.includes("CONFLICT")) ? "CONFLICT" : errors.some(error => error.includes("Trùng")) ? "DUPLICATE" : errors.length ? "MISSING_INFORMATION" : "NEW",
      });
    }
    setPreparedWorkbookRows(prepared);
    const rows = prepared.map(row => {
      const issues = row.errors.map(message => {
        const declaration = message.match(/^(.*?) · dòng (\d+) · cột ([^:]+):/);
        const columns = equipmentColumns.filter(column => message.includes(column));
        return {
          sheet: declaration?.[1] ?? 'Thiết bị bàn giao',
          row: declaration ? Number(declaration[2]) : row.row,
          column: declaration?.[3] ?? (columns.length ? columns.join(',') : 'customerCode,siteCode,manufacturerCode,categoryCode,modelCode,assetCode,serialNumber,policyCode,policyVersion'),
          message,
          suggestion: 'Sửa cột theo thông báo, giữ nguyên mã đã nhập rồi tải lại workbook.',
        };
      });
      return { row: row.row, valid: !issues.length, classification: row.classification, sheet: 'Thiết bị bàn giao', issues,
        column: issues.map(issue => issue.column).join('; '), message: row.errors.join(' ') || undefined,
        suggestion: issues[0]?.suggestion };
    });
    setPreview({ valid: rows.every(row => row.valid), count: rows.length, rows });
  }

  async function ensureWorkbookOrganizations(workbook: BusinessWorkbook) {
    const customerRows = workbook["Khách hàng và cơ sở"] ?? [];
    let refs = await lookupWorkbookOrganizations(workbook);
    const customerByCode = new Map(refs.customers.map(row => [keyOf(row.code), row]));
    const siteByCode = new Map(refs.sites.map(row => [keyOf(row.customerCode, row.code), row]));
    const contactByCode = new Map(refs.contacts.map(row => [keyOf(row.customerCode, row.code ?? ""), row]));
    const locationByCode = new Map(refs.locations.map(row => [keyOf(row.customerCode, row.siteCode, row.code ?? ""), row]));
    async function lookupAgain() {
      refs = await lookupWorkbookOrganizations(workbook);
      refs.customers.forEach(row => customerByCode.set(keyOf(row.code), row));
      refs.sites.forEach(row => siteByCode.set(keyOf(row.customerCode, row.code), row));
      refs.contacts.forEach(row => contactByCode.set(keyOf(row.customerCode, row.code ?? ""), row));
      refs.locations.forEach(row => locationByCode.set(keyOf(row.customerCode, row.siteCode, row.code ?? ""), row));
    }
    const uniqueCustomers = new Map<string, SheetRow>();
    for (const row of customerRows) if (!uniqueCustomers.has(textField(row, "customerCode"))) uniqueCustomers.set(textField(row, "customerCode"), row);
    for (const [code, row] of uniqueCustomers) {
      if (customerByCode.has(keyOf(code))) continue;
      try {
        const created = await api.organization<{ id: string; code: string; name: string; status: string }>("/customers", {
          method: "POST", body: { code, name: textField(row, "customerName"), ...(textField(row, "taxCode") ? { taxCode: textField(row, "taxCode") } : {}), ...(textField(row, "customerAddress") ? { address: textField(row, "customerAddress") } : {}) },
        });
        customerByCode.set(keyOf(code), created);
      } catch (error) {
        await lookupAgain();
        if (!customerByCode.has(keyOf(code))) throw error;
      }
    }
    const uniqueSites = new Map<string, SheetRow>();
    for (const row of customerRows) uniqueSites.set(keyOf(textField(row, "customerCode"), textField(row, "siteCode")), row);
    for (const [key, row] of uniqueSites) {
      if (siteByCode.has(key)) continue;
      const customer = customerByCode.get(keyOf(textField(row, "customerCode")));
      if (!customer) throw new Error("Không xác định được khách " + textField(row, "customerCode") + " để tạo cơ sở.");
      try {
        const created = await api.organization<{ id: string; customerId: string; code: string; status: string }>("/customers/" + customer.id + "/sites", {
          method: "POST", body: { code: textField(row, "siteCode"), name: textField(row, "siteName"), address: textField(row, "siteAddress") },
        });
        siteByCode.set(key, { ...created, customerCode: textField(row, "customerCode") });
      } catch (error) {
        await lookupAgain();
        if (!siteByCode.has(key)) throw error;
      }
    }
    const uniqueLocations = new Map<string, SheetRow>();
    for (const row of workbook["Thiết bị bàn giao"] ?? []) {
      if (textField(row, "locationCode")) uniqueLocations.set(keyOf(textField(row, "customerCode"), textField(row, "siteCode"), textField(row, "locationCode")), row);
    }
    for (const [key, row] of uniqueLocations) {
      if (locationByCode.has(key)) continue;
      const site = siteByCode.get(keyOf(textField(row, "customerCode"), textField(row, "siteCode")));
      if (!site) throw new Error("Không xác định được cơ sở " + textField(row, "siteCode") + " để tạo vị trí.");
      try {
        const created = await api.organization<{ id: string; code: string; status: string }>("/sites/" + site.id + "/locations", {
          method: "POST", body: { code: textField(row, "locationCode"), name: textField(row, "locationName"), type: "AREA" },
        });
        locationByCode.set(key, { ...created, customerCode: textField(row, "customerCode"), siteCode: textField(row, "siteCode") });
      } catch (error) {
        await lookupAgain();
        if (!locationByCode.has(key)) throw error;
      }
    }
    const uniqueContacts = new Map<string, SheetRow>();
    for (const row of customerRows) if (textField(row, "contactCode") && textField(row, "contactName")) uniqueContacts.set(keyOf(textField(row, "customerCode"), textField(row, "contactCode")), row);
    for (const [key, row] of uniqueContacts) {
      if (contactByCode.has(key)) continue;
      const customer = customerByCode.get(keyOf(textField(row, "customerCode")));
      if (!customer) throw new Error("Không xác định được khách " + textField(row, "customerCode") + " để tạo liên hệ.");
      const site = siteByCode.get(keyOf(textField(row, "customerCode"), textField(row, "siteCode")));
      try {
        const created = await api.organization<{ id: string; code: string; customerId: string }>("/customers/" + customer.id + "/contacts", {
          method: "POST", body: {
            code: textField(row, "contactCode"), name: textField(row, "contactName"),
            ...(site?.id ? { customerSiteId: site.id } : {}),
            ...(textField(row, "contactPosition") ? { position: textField(row, "contactPosition") } : {}),
            ...(textField(row, "contactPhone") ? { phone: textField(row, "contactPhone") } : {}),
            ...(textField(row, "contactEmail") ? { email: textField(row, "contactEmail") } : {}),
            ...(textField(row, "handoverContact").toUpperCase() === "YES" ? { isPrimary: true } : {}),
          },
        });
        contactByCode.set(key, { ...created, customerCode: textField(row, "customerCode") });
      } catch (error) {
        await lookupAgain();
        if (!contactByCode.has(key)) throw error;
      }
    }
    const matched = await lookupWorkbookOrganizations(workbook);
    for (const row of customerRows) {
      const customer = matched.customers.find(item => item.code === textField(row, 'customerCode'));
      const site = matched.sites.find(item => item.customerCode === textField(row, 'customerCode') && item.code === textField(row, 'siteCode'));
      const contact = matched.contacts.find(item => item.customerCode === textField(row, 'customerCode') && item.code === textField(row, 'contactCode'));
      if (!customer || customer.name !== textField(row, 'customerName') || customer.status !== 'ACTIVE') throw new Error('customerCode,customerName: CONFLICT; đối chiếu khách trong Organization.');
      if (!site || site.status !== 'ACTIVE' || (site.name !== undefined && site.name !== textField(row, 'siteName')) || (site.address !== undefined && site.address !== textField(row, 'siteAddress'))) throw new Error('siteCode,siteName,siteAddress: CONFLICT; đối chiếu cơ sở trong Organization.');
      if (textField(row, 'contactCode') && (!contact || (contact.name !== undefined && contact.name !== textField(row, 'contactName')) || (contact.customerSiteId && contact.customerSiteId !== site.id) || (textField(row, 'contactEmail') && contact.email !== textField(row, 'contactEmail')) || (textField(row, 'contactPhone') && contact.phone !== textField(row, 'contactPhone')))) throw new Error('contactCode: CONFLICT; đối chiếu liên hệ trong Organization.');
    }
    return matched;
  }

  async function workbookRequestBody(workbook: BusinessWorkbook, prepared: PreparedWorkbookRow[]) {
    const resolved: PreparedWorkbookRow[] = [];
    const orgErrors: Preview['rows'] = [];
    let refs: OrgLookups = { customers: [], sites: [], locations: [], contacts: [] };
    for (const item of prepared.filter(item => !item.errors.length)) {
      const customerCode = textField(item.source, 'customerCode'), siteCode = textField(item.source, 'siteCode');
      const scoped = { ...workbook,
        'Khách hàng và cơ sở': (workbook['Khách hàng và cơ sở'] ?? []).filter(row => textField(row, 'customerCode') === customerCode && textField(row, 'siteCode') === siteCode),
        'Thiết bị bàn giao': [item.source],
      };
      try {
        const found = await ensureWorkbookOrganizations(scoped);
        refs = { customers: [...refs.customers, ...found.customers], sites: [...refs.sites, ...found.sites], locations: [...refs.locations, ...found.locations], contacts: [...refs.contacts, ...found.contacts] };
        resolved.push(item);
      } catch (cause) {
        orgErrors.push({ row: item.row, sheet: 'Thiết bị bàn giao', column: 'customerCode,siteCode,contactCode,locationCode', valid: false, classification: 'CONFLICT', message: errorText(cause), suggestion: 'Đối chiếu Organization theo mã; sửa dòng liên quan rồi nhập lại. Bản ghi đã tạo sẽ được nối lại.' });
      }
    }
    pendingErrors.current = [...(preview?.rows.filter(row => !row.valid) ?? []), ...orgErrors];
    if (orgErrors.length) setPreview(current => current ? { ...current, valid: false, rows: current.rows.map(row => orgErrors.find(error => error.row === row.row) ?? row) } : current);
    if (!resolved.length) throw new Error('Không còn dòng hợp lệ sau đối chiếu Organization.');
    const customerByCode = new Map(refs.customers.map(row => [keyOf(row.code), row]));
    const siteByCode = new Map(refs.sites.map(row => [keyOf(row.customerCode, row.code), row]));
    const locationByCode = new Map(refs.locations.map(row => [keyOf(row.customerCode, row.siteCode, row.code ?? ""), row]));
    const rows = resolved.map(item => {
      const source = item.source;
      const customerCode = textField(source, "customerCode"), siteCode = textField(source, "siteCode"), locationCode = textField(source, "locationCode");
      const customer = customerByCode.get(keyOf(customerCode));
      const site = siteByCode.get(keyOf(customerCode, siteCode));
      const location = locationCode ? locationByCode.get(keyOf(customerCode, siteCode, locationCode)) : undefined;
      if (!customer || !site || (locationCode && !location) || !item.modelId) throw new Error("Không hoàn tất đối chiếu Organization/Model ở dòng thiết bị " + item.row + ".");
      return {
        sheet: "Thiết bị bàn giao",
        sourceRow: item.row,
        modelId: item.modelId,
        customerId: customer.id,
        customerSiteId: site.id,
        ...(location?.id ? { locationId: location.id } : {}),
        assetCode: textField(source, "assetCode"),
        serialNumber: textField(source, "serialNumber"),
        deliveryMethod: textField(source, "deliveryMethod").toUpperCase(),
        ...(textField(source, "purchaseDate") ? { purchaseDate: textField(source, "purchaseDate") } : {}),
        ...(textField(source, "actualHandoverDate") ? { handoverDate: textField(source, "actualHandoverDate") } : {}),
        ...(textField(source, "modelName") ? { displayName: textField(source, "modelName") } : {}),
        warranty: item.warranty,
        maintenance: item.maintenance,
        serviceCommitment: item.serviceCommitment,
      };
    });
    const resolvedByBackend = await api.asset<{ rows: typeof rows; errors: Preview['rows'] }>('/seller-intake/resolve-codes', { method: 'POST', body: { rows: resolved.map((item, index) => ({
      sourceRow: item.row, customerCode: textField(item.source, 'customerCode'), siteCode: textField(item.source, 'siteCode'), locationCode: textField(item.source, 'locationCode'),
      manufacturerCode: textField(item.source, 'manufacturerCode'), categoryCode: textField(item.source, 'categoryCode'), modelCode: textField(item.source, 'modelCode'), data: rows[index],
    })) } });
    pendingErrors.current = [...pendingErrors.current, ...resolvedByBackend.errors];
    if (!resolvedByBackend.rows.length) throw new Error('Backend chưa ánh xạ được dòng hợp lệ; kiểm tra mã nghiệp vụ.');
    const first = resolvedByBackend.rows[0];
    return { allowPartial: true, customerId: first.customerId, customerSiteId: first.customerSiteId, deliveryMethod: first.deliveryMethod, rows: resolvedByBackend.rows };
  }
  function requestBody() {
    const common = { allowPartial: true, customerId, customerSiteId, deliveryMethod, defaultModelId: modelId, ...(defaultLocationId ? { defaultLocationId } : {}) };
    return mappedRows
      ? { ...common, rows: mappedRows.map(row => ({
          ...(row.modelId || modelId ? { modelId: row.modelId || modelId } : {}),
          assetCode: row.assetCode,
          serialNumber: row.serialNumber,
          ...(row.displayName ? { displayName: row.displayName } : {}),
          ...(row.customerSiteId ? { customerSiteId: row.customerSiteId } : {}),
          ...(row.locationId ? { locationId: row.locationId } : {}),
          ...(row.purchaseDate ? { purchaseDate: row.purchaseDate } : {}),
          ...(row.handoverDate ? { handoverDate: row.handoverDate } : {}),
        })) }
      : { ...common, csv };
  }
  async function check(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setPreview(null);
    try {
      if (businessWorkbook) {
        await inspectBusinessWorkbook(businessWorkbook);
        return;
      }
      setPreview(
        await api.asset<Preview>("/bulk-handovers/preview", {
          method: "POST",
          body: requestBody(),
        }),
      );
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (pending.current || getSessionGeneration() !== generation) return;
    const hadCommand = !!command;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      let activeCommand = command;
      if (!activeCommand) {
        const body = businessWorkbook
          ? await workbookRequestBody(businessWorkbook, preparedWorkbookRows ?? [])
          : requestBody();
        if (businessWorkbook) {
          const verified = await api.asset<Preview>("/bulk-handovers/preview", { method: "POST", body });
          const columnNames: Record<string, string> = { modelId: 'manufacturerCode,categoryCode,modelCode', customerId: 'customerCode', customerSiteId: 'siteCode', locationId: 'locationCode', handoverDate: 'actualHandoverDate', warranty: 'warrantyStatus,policyCode,policyVersion', maintenance: 'maintenanceStatus,policyCode,policyVersion' };
          verified.rows = verified.rows.map(row => ({ ...row, column: row.column?.split(',').map(column => columnNames[column] ?? column).join(',') }));
          pendingErrors.current = [...pendingErrors.current, ...verified.rows.filter(row => !row.valid)];
          setPreview(current => current ? { ...current, valid: verified.valid && current.valid, rows: current.rows.map(row => verified.rows.find(item => item.row === row.row) ?? row) } : verified);
          if (!verified.rows.some(row => row.valid)) throw new Error('Không còn dòng hợp lệ sau đối chiếu backend.');
        }
        activeCommand = { key: crypto.randomUUID(), body, errors: pendingErrors.current };
        sessionStorage.setItem(storageKey, JSON.stringify(activeCommand));
        setCommand(activeCommand);
        setLocked(true);
      }
    } catch (cause) {
      setError(errorText(cause));
      pending.current = false;
      setBusy(false);
      return;
    }
    const activeCommand = command ?? JSON.parse(sessionStorage.getItem(storageKey) ?? "null") as BulkCommand | null;
    if (!activeCommand) {
      pending.current = false;
      setBusy(false);
      setError("Không lưu được mã phục hồi; chưa gửi lô.");
      return;
    }
    try {
      const value = await api.asset<BulkResult>("/bulk-handovers", {
        method: "POST",
        headers: { "Idempotency-Key": activeCommand.key },
        body: activeCommand.body,
      });
      if (generation === getSessionGeneration()) {
        setResult({ ...value, rows: [...(value.rows ?? []), ...(activeCommand.errors ?? []).filter(row => !value.rows?.some(item => item.row === row.row))].sort((a, b) => a.row - b.row) });
        sessionStorage.removeItem(storageKey);
      }
    } catch (cause) {
      if (cause instanceof ApiError && [400, 422].includes(cause.status) && !hadCommand) {
        setLocked(false);
        setCommand(null);
        sessionStorage.removeItem(storageKey);
      }
      setError(`${errorText(cause)} Kiểm tra kết quả lô trước khi nhập lại.`);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function recover() {
    if (!command) return;
    setBusy(true);
    setError("");
    try {
      const value = await api.asset<BulkResult>(`/bulk-handovers/${command.key}`);
      setResult({ ...value, rows: [...(value.rows ?? []), ...(command.errors ?? []).filter(row => !value.rows?.some(item => item.row === row.row))] });
      sessionStorage.removeItem(storageKey);
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 404
          ? "Chưa có kết quả lô. Bạn có thể gửi lại đúng lô bằng nút bên dưới; hệ thống giữ nguyên mã chống trùng."
          : errorText(cause),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <SetupPage
      title="Nhập lô thiết bị — tạo hồ sơ đăng ký"
      description="Nhập CSV/XLSX tối đa 2.000 dòng; mỗi máy có thể dùng model, cơ sở, vị trí và ngày riêng. Bước này lưu hồ sơ nháp, chưa tự kích hoạt bảo hành."
      actions={
        <Link to="/app/equipment-registrations">Hồ sơ đăng ký thiết bị</Link>
      }
    >
      <ol className="minh-steps">
        <li>1 · Chọn khách và danh sách máy</li>
        <li>2 · Kiểm tra dữ liệu</li>
        <li>3 · Xác nhận dòng hợp lệ, sửa và nhập lại phần lỗi</li>
      </ol>
      <details className="m1-card minh-ux-card">
        <summary>Đăng ký và bàn giao khác nhau thế nào?</summary>
        <p>Nhập lô là cách đăng ký nhiều máy cùng lúc. Sau khi tạo lô, mở từng hồ sơ để kiểm tra serial, nơi đặt máy, ngày thực tế và chính sách bảo hành/bảo trì.</p>
        <p>Tại địa điểm khách hàng: nhân viên gửi hồ sơ bàn giao, khách xem và xác nhận đúng nội dung đã gửi. Tại cửa hàng: nhân viên hoàn tất theo ngày bàn giao thực tế, không có bước khách xác nhận trên Portal.</p>
        <p>Bảo hành và bảo trì chỉ được áp dụng khi đủ điều kiện của phương thức bàn giao; không bắt đầu chỉ vì đã tải CSV.</p>
        <Link to="/app/equipment-registrations?handoverStatus=PENDING_CUSTOMER_CONFIRMATION">Theo dõi hồ sơ chờ khách xác nhận</Link>
      </details>
      {!result && (
        <form
          onSubmit={(event) => void check(event)}
          className="m1-card minh-ux-card"
        >
          <fieldset disabled={busy || locked}>
            <DirectoryPicker
              label="Khách hàng"
              area="organization"
              path="/customers?status=ACTIVE"
              selected={customerId}
              onChange={(id) => {
                setCustomer(id);
                setSite("");
                setLocation('');
                invalidate();
              }}
            />
            <DirectoryPicker
              key={customerId || 'no-customer'}
              label="Địa điểm khách hàng"
              area="organization"
              path={customerId ? `/customers/${customerId}/sites` : null}
              responseShape="list"
              selected={customerSiteId}
              onChange={(id) => {
                setSite(id);
                setLocation('');
                invalidate();
              }}
            />
            <DirectoryPicker
              label="Model mặc định của lô"
              area="assetM2"
              path="/equipment-models?status=ACTIVE"
              selected={modelId}
              onChange={(id) => {
                setModel(id);
                invalidate();
              }}
            />
            <label>
              Phương thức bàn giao
              <select
                value={deliveryMethod}
                onChange={(e) => {
                  setMethod(e.target.value);
                  invalidate();
                }}
              >
                <option value="CUSTOMER_SITE">Tại địa điểm khách hàng</option>
                <option value="STORE">Tại cửa hàng</option>
              </select>
            </label>
            <label>Vị trí mặc định trong địa điểm khách hàng
              <select value={defaultLocationId} disabled={!customerSiteId || locations.loading} onChange={event => { setLocation(event.target.value); invalidate(); }}>
                <option value="">Chưa xác định vị trí cụ thể</option>
                {locationOptions(locations.value ?? [], customerSiteId).map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
              </select>
            </label>
            {locations.error && <p role="alert">{locations.error}</p>}
            <label>
              File CSV / XLSX (tối đa 5 MB, 2.000 dòng)
              <input
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={async (event) => {
                  const readId = ++fileRead.current;
                  const file = event.target.files?.[0];
                  if (!file) return;
                  setFileRows(null);
                  setBusinessWorkbook(null);
                  setCsv("");
                  setImportFileName("");
                  invalidate();
                  if (file.size > 5000000) { setError("Chọn tệp không quá 5 MB."); return; }
                  const name = file.name.toLowerCase();
                  if (!name.endsWith('.xlsx') && !name.endsWith('.csv')) { setError('Chỉ nhận file .xlsx hoặc .csv.'); return; }
                  try {
                    if (name.endsWith('.xlsx')) {
                      const workbook = await parseXlsxWorkbook(file);
                      if (workbook["Khách hàng và cơ sở"] && workbook["Thiết bị bàn giao"] && workbook["Điều khoản dịch vụ"]) {
                        if (readId !== fileRead.current || generation !== getSessionGeneration()) return;
                        setBusinessWorkbook(workbook);
                        setFileRows(null);
                        setColumnMap({});
                        setImportFileName(file.name);
                        setCsv("");
                        invalidate();
                        return;
                      }
                    }
                    const imported = name.endsWith('.xlsx') ? await parseXlsx(file) : await parseCsvFile(file);
                    if (readId !== fileRead.current || generation !== getSessionGeneration()) return;
                    setBusinessWorkbook(null);
                    setFileRows(imported); setColumnMap(Object.fromEntries(importFields.map(field => [field, field in (imported[0] ?? {}) ? field : ''])));
                    setImportFileName(file.name); setCsv(''); invalidate();
                  } catch (cause) { if (readId === fileRead.current && generation === getSessionGeneration()) { setFileRows(null); setError(errorText(cause)); } }
                }}
              />
            </label>
            <button type="button" onClick={() => downloadHandoverWorkbook(false)}>Tải workbook XLSX trống (3 sheet)</button>
            <button type="button" onClick={() => downloadHandoverWorkbook(true)}>Tải workbook mẫu đã điền</button>
            <details>
              <summary>Từ điển cột và quy tắc nhập</summary>
              <p>Mã khách, cơ sở, liên hệ, vị trí, hãng, loại, model, gói, phiên bản, mã tài sản và serial là văn bản; giữ nguyên số 0 đầu. Ngày dùng YYYY-MM-DD. Không dùng UUID nội bộ làm mã nghiệp vụ.</p>
              <table><thead><tr><th>Sheet</th><th>Trường chính</th><th>Bắt buộc / tham chiếu</th><th>Ví dụ</th></tr></thead><tbody>
                <tr><td>Khách hàng và cơ sở</td><td>customerCode, siteCode, contactCode</td><td>customerCode + tên khách; siteCode + tên và địa chỉ cơ sở. contactCode phân biệt đầu mối; lặp khóa khi có nhiều liên hệ.</td><td>KH-0001 · CS-0001 · LH-0001</td></tr>
                <tr><td>Thiết bị bàn giao</td><td>documentNo, customerCode, siteCode, manufacturerCode, categoryCode, modelCode, serialNumber, assetCode</td><td>Một dòng/máy; khóa tham chiếu phải khớp sheet danh mục và catalog tenant. deliveryMethod: STORE hoặc CUSTOMER_SITE.</td><td>APPLE · PHONE · IPH15 · 000000000001</td></tr>
                <tr><td>Điều khoản dịch vụ</td><td>policyCode, policyVersion, serviceType</td><td>Liên kết bằng policyCode + phiên bản; WARRANTY, MAINTENANCE hoặc NONE. coverage status: YES, NO, UNKNOWN.</td><td>BH-24T · 2 · WARRANTY</td></tr>
              </tbody></table>
              <p>Ngày giao thực tế là ngày áp dụng bảo hành; ngày mua chỉ để tham khảo. Tên gần giống hoặc thiếu mã cần đối chiếu, hệ thống không tự nối theo tên gần đúng.</p>
            </details>
            <a
              download="mau-ban-giao.csv"
              href={`data:text/csv;charset=utf-8,${encodeURIComponent("\uFEFF" + sample)}`}
            >
              Tải mẫu CSV
            </a>
            <label>
              Nội dung CSV (nếu không chọn file)
              <textarea
              required={!fileRows && !businessWorkbook}
                maxLength={5000000}
                rows={8}
                value={csv}
              disabled={!!fileRows || !!businessWorkbook}
                placeholder={sample}
                onChange={(e) => {
                  fileRead.current++;
                  setCsv(e.target.value);
                  invalidate();
                }}
              />
            </label>
            {importFileName && <p>Đã đọc {importFileName}{businessWorkbook ? ` · ${businessWorkbook["Thiết bị bàn giao"]?.length ?? 0} máy, ${businessWorkbook["Khách hàng và cơ sở"]?.length ?? 0} liên kết khách/cơ sở/liên hệ` : fileRows ? ` · ${fileRows.length.toLocaleString("vi-VN")} dòng` : " · CSV"}</p>}
            {!!fileRows?.length && <fieldset><legend>Ghép cột trong tệp</legend><div className="management-fields">{importFields.map(field => <label key={field}>{fieldLabels[field]}<select value={columnMap[field] || ''} onChange={event => { setColumnMap(current => ({ ...current, [field]: event.target.value })); invalidate(); }}><option value="">{['assetCode', 'serialNumber'].includes(field) ? 'Chọn cột bắt buộc' : 'Không có / dùng giá trị mặc định'}</option>{Object.keys(fileRows[0]).map(header => <option key={header} value={header}>{header}</option>)}</select></label>)}</div><p>Ngày theo YYYY-MM-DD; model, cơ sở và vị trí dùng mã định danh từ danh mục hiện có.</p></fieldset>}
            <p>Ngày dùng YYYY-MM-DD hoặc ngày Excel. Các cột modelId, customerSiteId, locationId, purchaseDate và handoverDate được phép khai báo theo từng máy. Ngày mua không thay đổi ngày bắt đầu bảo hành.</p>
          </fieldset>
          <button
            disabled={
              busy ||
              locked ||
              (!businessWorkbook && (!customerId || !customerSiteId)) ||
              (!businessWorkbook && (!modelId && !mappedRows?.every(row => row.modelId))) ||
              (!!fileRows && (!columnMap.assetCode || !columnMap.serialNumber)) ||
              !(businessWorkbook || fileRows?.length || csv)
            }
          >
            {busy ? "Đang kiểm tra…" : "Kiểm tra danh sách"}
          </button>
        </form>
      )}
      <SellerAccountTasks />
      {error && (
        <p role="alert" className="m1-error">
          {error}
        </p>
      )}
      {preview && !result && (
        <section className="m1-card minh-ux-card">
          <h2>
            {preview.valid
              ? `${preview.count} máy hợp lệ`
              : `${preview.rows.filter(row => row.valid).length} dòng hợp lệ; giữ lỗi để sửa và nhập lại`}
          </h2>
          <table>
            <thead>
              <tr>
                <th>Dòng dữ liệu</th>
                <th>Kết quả kiểm tra</th>
              </tr>
            </thead>
            <tbody>
              {preview.rows.map((row) => (
                <tr key={row.row}>
                  <td>{row.sheet ?? "Thiết bị bàn giao"} · {row.row}{row.column ? ` · ${row.column}` : ""}</td>
                  <td>{row.valid ? (row.classification ?? "Hợp lệ") : `${row.classification ? `${row.classification} · ` : ""}${row.message ?? "Cần đối chiếu"}`}{row.suggestion && <p>{row.suggestion}</p>}{!!row.issues?.length && <ul>{row.issues.map((issue, index) => <li key={index}>{issue.sheet} · dòng {issue.row} · cột {issue.column}: {issue.message} {issue.suggestion}</li>)}</ul>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Chưa kích hoạt bảo hành hoặc bảo trì ở bước này. Mỗi máy có hồ sơ
            chính sách và xác nhận riêng.
          </p>
          {preview.rows.some(row => row.valid) && (
            <button disabled={busy} onClick={() => void submit()}>
              {locked
                ? "Gửi lại đúng lô đã chọn"
                : `Xác nhận ${preview.rows.filter(row => row.valid).length} dòng hợp lệ`}
            </button>
          )}
        </section>
      )}
      {locked && !result && command && (
        <section className="m1-card minh-ux-card">
          <h2>Đối chiếu kết quả</h2>
          <p>
            Mã lô: <code>{command.key}</code>
          </p>
          <button disabled={busy} onClick={() => void recover()}>
            Kiểm tra lô đã tạo
          </button>
          <button disabled={busy} onClick={() => void submit()}>
            Gửi lại đúng lô đã lưu
          </button>
        </section>
      )}
      {locked && !command && saved.error && <button onClick={() => {
        sessionStorage.removeItem(storageKey); setLocked(false); setError('');
      }}>Tôi đã đối chiếu hồ sơ, bắt đầu lô mới</button>}
      {result && (
        <section className="m1-card minh-ux-card">
          <h2>Đã đối chiếu {result.registrations.length} hồ sơ</h2>
          {!!result.rows?.some(row => !row.valid) && <><p>Các dòng sau chưa nhập. Sửa workbook rồi nhập lại; giữ nguyên mã của dòng đã nhập để nối hồ sơ hiện có.</p><ul>{result.rows.filter(row => !row.valid).map(row => <li key={`${row.sheet}:${row.row}`}>{row.classification} · {row.sheet} · dòng {row.row} · cột {row.column}: {row.message} {row.suggestion}</li>)}</ul></>}
          <p>
            Tiếp tục vào từng hồ sơ để kiểm tra bảo hành, bảo trì và gửi xác
            nhận theo phương thức bàn giao.
          </p>
          <ol>
            {result.registrations.map((row, index) => (
              <li key={row.id}>
                <Link to={`/app/equipment-registrations/${row.id}`}>
                  {row.equipmentSummary
                    ? `${row.equipmentSummary.assetCode} · ${row.equipmentSummary.serialNumber}`
                    : `Máy dòng ${index + 1}`}{" "}
                  · Hoàn thiện bàn giao
                </Link>
              </li>
            ))}
          </ol>
          <button
            onClick={() => {
              setResult(null);
              setLocked(false);
              setPreview(null);
              setCommand(null);
              setCsv("");
              setFileRows(null);
              setBusinessWorkbook(null);
              setImportFileName("");
            }}
          >
            Nhập lô tiếp theo
          </button>
        </section>
      )}
    </SetupPage>
  );
}

type PublicEquipment = {
  name: string;
  model: string;
  warrantyStatus: string;
  formToken: string;
  formExpiresAt: string;
};
async function anonymous<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${bases.asset}${path}`, {
    method: body ? "POST" : "GET",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok)
    throw new ApiError(response.status, 'PUBLIC_QR_ERROR',
      response.status === 429
        ? "Bạn đã thao tác nhiều lần. Vui lòng chờ một phút rồi thử lại."
        : "Chưa thể thực hiện. Mã có thể chưa được bật tra cứu công khai, đã thu hồi hoặc biểu mẫu đã hết hạn.",
    );
  return response.json();
}
export function PublicQrLandingPage() {
  const { token = "" } = useParams();
  return <PublicQrLanding key={token} token={token} />;
}
function PublicQrLanding({ token }: { token: string }) {
  const [data, setData] = useState<PublicEquipment | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [reference, setReference] = useState("");
  const [pendingBody, setPendingBody] = useState<Record<string, unknown> | null>(null);
  const inFlight = useRef(false);
  useEffect(() => {
    let active = true;
    anonymous<PublicEquipment>(
      `/public/equipment-by-qr/${encodeURIComponent(token)}`,
    ).then(
      (value) => {
        if (active) {
          setData(value);
          setError("");
        }
      },
      (cause) => {
        if (active) setError(cause instanceof ApiError ? cause.message : 'Chưa tải được thông tin thiết bị. Kiểm tra kết nối và thử lại.');
      },
    );
    return () => {
      active = false;
    };
  }, [token]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || inFlight.current) return;
    const form = new FormData(event.currentTarget);
    const body = pendingBody ?? {
      formToken: data.formToken, contactName: form.get('name'), contactPhone: form.get('phone'),
      description: form.get('description'), consent: form.get('consent') === 'on',
    };
    setPendingBody(body); inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await anonymous<{ reference: string }>(
        `/public/equipment-by-qr/${encodeURIComponent(token)}/inquiries`,
        body,
      );
      setReference(result.reference);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 400 && !pendingBody) setPendingBody(null);
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Chưa xác định được kết quả gửi. Giữ biểu mẫu để thử lại cùng nội dung.",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <main className="minh-public-page">
      <header>
        <span className="minh-eyebrow">DỊCH VỤ THIẾT BỊ</span>
        <h1>Thông tin và hỗ trợ thiết bị</h1>
        <p>Tra cứu bằng mã được dán trên máy.</p>
      </header>
      {error && (
        <p role="alert" className="m1-error">
          {error}
        </p>
      )}
      {!data && !error && <p role="status">Đang kiểm tra mã…</p>}
      {data && (
        <section className="m1-card minh-ux-card">
          <h2>{data.name}</h2>
          <p>
            Model: <strong>{data.model}</strong>
          </p>
          <p>
            Bảo hành:{" "}
            <strong>
              {{
                IN_WARRANTY: "Còn thời hạn",
                OUT_OF_WARRANTY: "Đã hết thời hạn",
                NO_WARRANTY: "Chưa có bảo hành có hiệu lực",
              }[data.warrantyStatus] ?? "Cần xác minh"}
            </strong>
          </p>
          <p>
            Tình trạng bảo hành được tính theo thời điểm tra cứu. Nhân viên sẽ
            đánh giá sự cố có thuộc phạm vi bảo hành hay không.
          </p>
        </section>
      )}
      {reference ? (
        <section className="m1-card minh-ux-card" role="status">
          <h2>Đã ghi nhận thông tin</h2>
          <p>
            Nhân viên cần liên hệ xác minh trước khi tiếp nhận thành yêu cầu
            dịch vụ.
          </p>
          <p>
            Mã tham chiếu: <code>{reference}</code>
          </p>
          <p>Biểu mẫu này chưa đặt lịch hoặc tạo lệnh công việc.</p>
        </section>
      ) : (
        data && (
          <section className="m1-card minh-ux-card">
            <h2>Báo sự cố để được liên hệ</h2>
            <form
              onSubmit={(event) => void submit(event)}
              className="minh-intake-form"
            >
              <fieldset disabled={busy || !!pendingBody}>
                <label>
                  Họ và tên
                  <input
                    name="name"
                    required
                    maxLength={100}
                    autoComplete="name"
                  />
                </label>
                <label>
                  Số điện thoại
                  <input
                    name="phone"
                    required
                    type="tel"
                    pattern="\+?[0-9 \(\)\-]{8,30}"
                    maxLength={30}
                    autoComplete="tel"
                  />
                </label>
                <label>
                  Mô tả sự cố
                  <textarea
                    name="description"
                    required
                    minLength={10}
                    maxLength={4000}
                    rows={5}
                    placeholder="Máy đang gặp vấn đề gì, xuất hiện từ khi nào?"
                  />
                </label>
                <label className="minh-consent">
                  <input type="checkbox" name="consent" required /> Tôi đồng ý
                  cung cấp thông tin để doanh nghiệp liên hệ xác minh và xử lý
                  sự cố.
                </label>
              </fieldset>
              <p>
                Biểu mẫu có hiệu lực 15 phút. Giữ nguyên nội dung khi thử lại
                sau lỗi kết nối. Ảnh/video sẽ được bổ sung qua nhân viên sau khi
                xác minh.
              </p>
              <button disabled={busy}>
                {busy ? "Đang gửi…" : "Gửi thông tin sự cố"}
              </button>
            </form>
          </section>
        )
      )}
      <Link to={`/portal/qr/${encodeURIComponent(token)}/secure`}>
        Đăng nhập để xem hồ sơ thiết bị theo quyền
      </Link>
    </main>
  );
}

type QrSettings = {
  enabled: boolean;
  hasQr: boolean;
  eligible: boolean;
  routingReady: boolean;
  name: string;
  publicUrl: string | null;
};
export function PublicQrSettingsPage() {
  const { id = "" } = useParams();
  const [revision, setRevision] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const state = useDirectory<QrSettings>(
    "assetM2",
    `/equipment/${id}/qr-codes/public`,
    revision,
  );
  async function setPublic(enabled: boolean) {
    setBusy(true);
    setError("");
    try {
      await api.asset(`/equipment/${id}/qr-codes/public`, {
        method: "PUT",
        body: { enabled },
      });
      setRevision((v) => v + 1);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <SetupPage
      title="Quyền tra cứu QR công khai"
      actions={<Link to={`/app/equipment/${id}`}>Hồ sơ thiết bị</Link>}
    >
      {state.loading && <p role="status">Đang tải…</p>}
      {(state.error || error) && <p role="alert">{state.error || error}</p>}
      {state.value && (
        <section className="m1-card minh-ux-card">
          <h2>{state.value.name}</h2>
          <p>
            Trạng thái:{" "}
            <strong>
              {state.value.enabled
                ? "Đang cho phép tra cứu công khai"
                : "Chỉ xem hồ sơ sau đăng nhập"}
            </strong>
          </p>
          <p>
            Khi bật, người giữ QR xem được tên/model và tình trạng bảo hành; có
            thể gửi thông tin để chờ xác minh. Khách hàng, địa điểm, serial đầy
            đủ và lịch sử phục vụ được giữ trong hồ sơ có phân quyền.
          </p>
          {!state.value.hasQr && (
            <p>
              Thiết bị chưa có mã QR hiệu lực. Vào hồ sơ thiết bị để tạo mã
              trước.
            </p>
          )}
          {!state.value.routingReady && <p>Địa điểm cần được phân bổ cho chi nhánh phục vụ trước khi bật báo lỗi công khai. Liên hệ quản trị doanh nghiệp để hoàn thiện cấu hình.</p>}
          <button
            disabled={busy || !state.value.hasQr || (!state.value.enabled && !state.value.eligible)}
            onClick={() => void setPublic(!state.value!.enabled)}
          >
            {busy
              ? "Đang cập nhật…"
              : state.value.enabled
                ? "Tắt tra cứu công khai"
                : "Bật tra cứu công khai"}
          </button>
          {state.value.enabled && state.value.publicUrl && (
            <p>
              <a href={state.value.publicUrl} target="_blank" rel="noreferrer">
                Mở trang công khai để kiểm tra
              </a>
            </p>
          )}
          <p>
            Mã đổi/thu hồi hoặc máy chuyển địa điểm sẽ cần kiểm tra và bật lại
            quyền công khai.
          </p>
        </section>
      )}
    </SetupPage>
  );
}

type Inquiry = {
  id: string;
  equipmentId: string;
  contactName: string;
  contactPhone: string;
  description: string;
  status: string;
  createdAt: string;
  resolutionNote: string | null;
};
function InquiryCard({ row, onSaved }: { row: Inquiry; onSaved: () => void }) {
  const [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function decide(status: string) {
    if (!note.trim()) {
      setError("Ghi kết quả xác minh hoặc lý do từ chối.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.asset(`/public-qr-inquiries/${row.id}/decision`, {
        method: "POST",
        body: { status, note },
      });
      onSaved();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="m1-card minh-ux-card">
      <h2>{row.contactName}</h2>
      <p>
        <a href={`tel:${row.contactPhone.replace(/[^+0-9]/g, "")}`}>
          {row.contactPhone}
        </a>{" "}
        · {new Date(row.createdAt).toLocaleString("vi-VN")}
      </p>
      <p className="minh-preserve-text">{row.description}</p>
      <Link to={`/app/equipment/${row.equipmentId}`}>
        Đối chiếu hồ sơ thiết bị
      </Link>
      {row.status === "NEW" ? (
        <>
          <label>
            Kết quả liên hệ / lý do xử lý
            <textarea
              value={note}
              maxLength={2000}
              disabled={busy}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="registration-actions">
            <button disabled={busy} onClick={() => void decide("ACKNOWLEDGED")}>
              Đã liên hệ xác minh
            </button>
            <button disabled={busy} onClick={() => void decide("REJECTED")}>
              Không tiếp nhận
            </button>
          </div>
          <p>
            Sau khi xác minh, tạo yêu cầu dịch vụ bằng tài khoản nhân viên và
            ghi mã tham chiếu này: {row.id}. Đánh dấu đã liên hệ chưa tự tạo yêu
            cầu hoặc WO.
          </p>
        </>
      ) : (
        <p>
          {row.status === "ACKNOWLEDGED"
            ? "Đã liên hệ xác minh"
            : "Không tiếp nhận"}{" "}
          · {row.resolutionNote}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </article>
  );
}
export function PublicQrInquiriesPage() {
  const [status, setStatus] = useState("NEW"),
    [page, setPage] = useState(1),
    [revision, setRevision] = useState(0);
  const state = useDirectory<Page<Inquiry>>(
    "assetM2",
    `/public-qr-inquiries?page=${page}&pageSize=20&status=${status}`,
    revision,
  );
  return (
    <SetupPage
      title="Báo lỗi QR chờ xác minh"
      description="Thông tin từ người quét QR chưa được xác thực. Liên hệ người gửi và đối chiếu thiết bị trước khi tiếp nhận dịch vụ."
    >
      <label>
        Trạng thái
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="NEW">Chờ liên hệ</option>
          <option value="ACKNOWLEDGED">Đã liên hệ xác minh</option>
          <option value="REJECTED">Không tiếp nhận</option>
        </select>
      </label>
      {state.loading && <p role="status">Đang tải…</p>}
      {state.error && <p role="alert">{state.error}</p>}
      {state.value?.items.map((row) => (
        <InquiryCard
          key={row.id}
          row={row}
          onSaved={() => setRevision((v) => v + 1)}
        />
      ))}
      {state.value && !state.value.items.length && (
        <p>Không có báo lỗi trong nhóm này.</p>
      )}
      <div className="registration-pagination">
        <button disabled={page === 1} onClick={() => setPage(page - 1)}>
          Trước
        </button>
        <span>
          Trang {page} · {state.value?.total ?? 0} báo lỗi
        </span>
        <button
          disabled={!state.value || page * 20 >= state.value.total}
          onClick={() => setPage(page + 1)}
        >
          Sau
        </button>
      </div>
    </SetupPage>
  );
}
