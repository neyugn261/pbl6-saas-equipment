import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { bases } from "../api/config";
import { getSessionGeneration, useSession } from "../auth/session";
import { DirectoryPagination, SetupPage } from "./registration-shared";
import { useDirectory, errorText } from "./registration-data";
import { AdminDialog } from "./administration-ui";
import type { Page } from "../types/domain";
import { workbookSourceRow, withWorkbookSourceRow, downloadBlob, makeCsv, makeXlsxWorkbook, parseCsvFile, parseXlsxWorkbook, type SheetRow } from '../features/equipment/spreadsheet';
import { csvColumns, equipmentColumns, handoverCsvRows, handoverWorkbook, serviceHandoverWorkbook, termColumn, termGroups } from "../features/equipment/handover-file";
import "./minh-asset-ux.css";

type BulkResult = {
  autoPlanning?: { status: string; planned?: number; message?: string };
  id: string;
  status: string;
  rows?: Preview["rows"];
  createdOrganization?: OrganizationChanges;
  catalogChanges?: { manufacturers: CatalogEntry[]; categories: CatalogEntry[]; models: CatalogEntry[]; linkedModels: CatalogEntry[] };
  createdWarranties?: { id: string; equipmentId: string; assetCode: string; serialNumber: string; startDate: string; endDate: string }[];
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
type CatalogEntry = { id: string; code: string; name: string };
type OrganizationEntry = CatalogEntry & { customerId?: string; context?: string };
type OrganizationChanges = Record<'customers' | 'sites' | 'locations' | 'contacts', OrganizationEntry[]>;
const emptyOrganizationChanges = (): OrganizationChanges => ({ customers: [], sites: [], locations: [], contacts: [] });
type ImportRow = {
  row: number;
  valid: boolean;
  classification?: string;
  sheet?: string;
  column?: string;
  suggestion?: string;
  message?: string;
  issues?: RowIssue[];
  registrationId?: string;
  assetCode?: string;
  serialNumber?: string;
};
type RowIssue = { sheet: string; row: number; column: string; message: string; suggestion: string };
class WorkbookSiteCodeConflict extends Error {}
type CatalogIssue = { entered: string; reason: string; count: number };
type ModelWarranty = { id: string; name: string; durationMonths: number; revision: number };
type CatalogPreviewRow =
  | { row: number; valid: false; column: string; message: string; classification: string }
  | { row: number; valid: true; modelId?: string; manufacturerCode: string; categoryCode: string; modelCode: string; createManufacturer: boolean; createCategory: boolean; createModel: boolean; linkModel: boolean; modelWarranty?: ModelWarranty };
type Preview = {
  valid: boolean;
  count: number;
  rows: ImportRow[];
  catalogIssues?: CatalogIssue[];
  catalogChanges?: { manufacturers: string[]; categories: string[]; models: string[]; links: string[] };
};
type BulkCommand = {
  key: string;
  body: { rows: { sourceRow: number; assetCode: string; serialNumber: string }[] };
  errors?: ImportRow[];
  createdCustomers?: CatalogEntry[];
  createdOrganization?: OrganizationChanges;
};

function importResult(value: BulkResult, command: BulkCommand): BulkResult {
  const rows = new Map((command.errors ?? []).map(row => [row.row, row]));
  const submittedRows = new Map(command.body.rows?.map(row => [row.sourceRow, row]));
  for (const row of value.rows ?? []) {
    const submitted = submittedRows.get(row.row);
    rows.set(row.row, { assetCode: submitted?.assetCode, serialNumber: submitted?.serialNumber, ...row });
  }
  return { ...value, createdOrganization: command.createdOrganization ?? (command.createdCustomers && {
    ...emptyOrganizationChanges(), customers: command.createdCustomers,
  }), rows: [...rows.values()].sort((a, b) => a.row - b.row) };
}

function ImportCreatedGroups({ groups }: { groups: { label: string; rows: (OrganizationEntry & { path: string })[] }[] }) {
  return groups.filter(group => group.rows.length).map(group => (
    <details className="bulk-import__report-group" key={group.label}>
      <summary>{group.label} ({group.rows.length})</summary>
      <ul className="bulk-import__catalog">
        {group.rows.map(row => <li key={row.id}>
          <Link to={row.path}>{row.name}</Link>
          <span>{row.code}{row.context ? ` · ${row.context}` : ""}</span>
        </li>)}
      </ul>
    </details>
  ));
}
type BusinessWorkbook = Record<string, SheetRow[]>;
type OrgLookups = {
  customers: { id: string; code: string; name: string; address?: string | null; status: string }[];
  sites: { id: string; customerId: string; customerCode: string; code: string; name?: string; address?: string; status: string }[];
  locations: { id: string; customerCode: string; siteCode: string; code: string | null; name?: string; type?: string; parentId?: string | null; status: string }[];
  contacts: { id: string; customerId: string; customerCode: string; code: string | null; name?: string; email?: string | null; phone?: string | null; position?: string | null; isPrimary?: boolean; customerSiteId?: string | null; status?: string }[];
};
type PreparedWorkbookRow = {
  source: SheetRow;
  row: number;
  customerId?: string;
  siteId?: string;
  locationId?: string;
  warranty: Record<string, unknown>;
  modelWarranty?: ModelWarranty;
  maintenance: Record<string, unknown>;
  serviceCommitment: Record<string, unknown>;
  errors: string[];
  classification?: string;
};
function groupWorkbookCommitments(rows: PreparedWorkbookRow[]) {
  const groups = new Map<string, PreparedWorkbookRow[]>();
  for (const row of rows.filter(row => !row.errors.length)) {
    const key = JSON.stringify([row.serviceCommitment.batchCode, textField(row.source, 'customerCode'),
      textField(row.source, 'manufacturerCode'), textField(row.source, 'categoryCode'), textField(row.source, 'modelCode'),
      row.serviceCommitment.warranty, row.serviceCommitment.maintenance]);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()];
}
function downloadHandoverWorkbook(withSample = false) {
  const bytes = makeXlsxWorkbook(serviceHandoverWorkbook(withSample));
  downloadBlob(new Blob([bytes.buffer as ArrayBuffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), withSample ? "mau-ban-giao-50-thiet-bi.xlsx" : "mau-nhap-ban-giao.xlsx");
}

function downloadHandoverCsv() {
  const rows = handoverCsvRows(handoverWorkbook(true));
  downloadBlob(new Blob([makeCsv(csvColumns, rows)], { type: "text/csv;charset=utf-8" }), "mau-ban-giao-50-thiet-bi.csv");
}

function inlineServiceTerm(row: SheetRow, group: (typeof termGroups)[number]): SheetRow | null {
  const fields = group.fields.flatMap(field => {
    const value = textField(row, termColumn(group.prefix, field));
    return value ? [[field, value]] : [];
  });
  return fields.length ? {
    policyCode: textField(row, 'policyCode'), policyVersion: textField(row, 'policyVersion'),
    batchCode: textField(row, "batchCode"), manufacturerCode: textField(row, "manufacturerCode"), categoryCode: textField(row, "categoryCode"), modelCode: textField(row, "modelCode"), serviceType: group.type, ...Object.fromEntries(fields),
  } : null;
}

function csvToWorkbook(rows: SheetRow[]): BusinessWorkbook {
  if (!rows.length) throw new Error("CSV cần có ít nhất một dòng thiết bị.");
  const required = ["batchCode", "customerCode", "customerName", "siteCode", "siteName", "siteAddress", "manufacturerCode", "categoryCode", "modelCode", "assetCode", "serialNumber", "deliveryMethod"];
  const missing = required.filter(column => !(column in rows[0]));
  if (missing.length) throw new Error(`CSV thiếu cột ${missing.join(", ")}. Hãy dùng mẫu CSV trong cửa sổ này.`);
  if (!("warrantyStatus" in rows[0]) && !("warrantySource" in rows[0])) throw new Error("CSV cần cột warrantySource hoặc warrantyStatus.");
  const terms = new Map<string, SheetRow>();
  rows.forEach((row, index) => {
    for (const group of termGroups) {
      if (textField(row, `${group.prefix}Status`).toUpperCase() !== "YES") continue;
      const term = inlineServiceTerm(row, group);
      if (!term) continue;
      const key = JSON.stringify(term);
      if (!terms.has(key)) terms.set(key, withWorkbookSourceRow(term, workbookSourceRow(row, index)));
    }
  });
  return {
    "Khách hàng và cơ sở": rows,
    "Thiết bị bàn giao": rows,
    "Điều khoản dịch vụ": [...terms.values()],
  };
}

const textField = (row: SheetRow, field: string) => String(row[field] ?? "").trim();
const keyOf = (...parts: string[]) => parts.map(part => part.trim()).join("\u0000");
function workbookLocations(row: SheetRow) {
  const path = textField(row, "locationPath");
  const code = textField(row, "locationCode");
  const name = textField(row, "locationName");
  if (!path) return code ? [{ code, name, type: "AREA", parentCode: "", explicit: false }] : [];
  const nodes = path.split(">").map(part => part.split("|").map(value => value.trim()));
  if (nodes.some(([type, code, name, ...extra]) =>
    !["BUILDING", "FLOOR", "ROOM", "AREA"].includes(type) || !code || code.length > 50 || !name || name.length > 150 || extra.length > 0)
    || new Set(nodes.map(node => node[1])).size !== nodes.length) return null;
  const [, leafCode, leafName] = nodes[nodes.length - 1];
  if (code !== leafCode || (name && name !== leafName)) return null;
  return nodes.map(([type, code, name], index) => ({ code, name, type, parentCode: nodes[index - 1]?.[1] ?? "", explicit: true }));
}
const workbookLocationKey = (row: SheetRow, locationCode: string) =>
  keyOf(textField(row, "customerCode"), textField(row, "siteCode"), locationCode);
const catalogFields = ["manufacturerCode", "manufacturerName", "categoryCode", "categoryName", "modelCode", "modelName"];
const workbookModel = (row: SheetRow) => Object.fromEntries(
  catalogFields.flatMap(field => {
    const value = textField(row, field);
    return value ? [[field, value]] : [];
  }),
);
const catalogPreview = (rows: { sourceRow: number; modelCatalog: Record<string, string>; useModelWarranty?: boolean }[]) =>
  api.asset<{ rows: CatalogPreviewRow[]; capabilities?: { recordWarranty: boolean; recordMaintenance: boolean } }>(
    "/bulk-handovers/catalog-preview", { method: "POST", body: { rows } },
  );
const warrantyExpiry = (dateText: string, months: number) => {
  const [year, month, day] = dateText.split("-").map(Number);
  const targetMonth = month - 1 + months;
  const first = new Date(Date.UTC(year, targetMonth, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const anniversary = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(day, lastDay)));
  anniversary.setUTCDate(anniversary.getUTCDate() - 1);
  return anniversary.toISOString().slice(0, 10);
};

async function lookupWorkbookOrganizations(workbook: BusinessWorkbook): Promise<OrgLookups> {
  const customerRows = workbook["Khách hàng và cơ sở"] ?? [];
  const equipmentRows = workbook["Thiết bị bàn giao"] ?? [];
  const unique = (values: string[]) => [...new Set(values.filter(Boolean))];
  const body = {
    customerCodes: unique([...customerRows.map(row => textField(row, "customerCode")), ...equipmentRows.map(row => textField(row, "customerCode"))]),
    sites: unique([...customerRows, ...equipmentRows].map(row => keyOf(textField(row, "customerCode"), textField(row, "siteCode"))))
      .map(key => { const [customerCode, code] = key.split("\u0000"); return { customerCode, code }; }),
    locations: unique(equipmentRows.flatMap(row => (workbookLocations(row) ?? []).map(location => workbookLocationKey(row, location.code))))
      .map(key => { const [customerCode, code, locationCode] = key.split("\u0000"); return { customerCode, code, locationCode }; }),
    contacts: unique(customerRows.filter(row => textField(row, "contactCode")).map(row => keyOf(textField(row, "customerCode"), textField(row, "contactCode"))))
      .map(key => { const [customerCode, code] = key.split("\u0000"); return { customerCode, code }; }),
  };
  return api.organization<OrgLookups>("/lookups/batch", { method: "POST", body: Object.fromEntries(Object.entries(body).filter(([, values]) => values.length)) });
}

function makeWorkbookServiceChoices(equipment: SheetRow, terms: SheetRow[], customerAdmin?: { name: string; email: string }) {
  const code = textField(equipment, "policyCode"), version = textField(equipment, "policyVersion");
  const findTerm = (group: (typeof termGroups)[number]) => {
    const inline = inlineServiceTerm(equipment, group);
    if (inline) return [inline];
    return terms
      .filter(row => textField(row, "policyCode") === code && textField(row, "policyVersion") === version && textField(row, "serviceType").toUpperCase() === group.type
        && ["batchCode", "manufacturerCode", "categoryCode", "modelCode"].every(field => !textField(row, field) || textField(row, field).toUpperCase() === textField(equipment, field).toUpperCase()))
      .map(row => Object.fromEntries(Object.entries(row).filter(([, value]) => value.trim()).map(([key, value]) => [key, key === "serviceType" ? group.type : value.trim()])));
  };
  const warrantyStatus = (textField(equipment, "warrantyStatus") || "UNKNOWN").toUpperCase();
  const maintenanceStatus = (textField(equipment, "maintenanceStatus") || "UNKNOWN").toUpperCase();
  const [warrantyTerms, maintenanceTerms] = termGroups.map(findTerm);
  const warrantyTerm = warrantyTerms.length === 1 ? warrantyTerms[0] : null;
  const maintenanceTerm = maintenanceTerms.length === 1 ? maintenanceTerms[0] : null;
  const handoverDate = textField(equipment, "actualHandoverDate");
  let warranty: Record<string, unknown> = { mode: "UNCONFIRMED" };
  if (warrantyStatus === "NO") warranty = { mode: "NONE", reason: "Bên bán xác nhận hồ sơ không kèm bảo hành." };
  if (warrantyStatus === "YES" && warrantyTerm) {
    const basis = textField(warrantyTerm, "startBasis") || (textField(warrantyTerm, "effectiveDate") ? "FIXED" : "HANDOVER");
    const startDate = basis === "PURCHASE" ? textField(equipment, "purchaseDate") : basis === "FIXED" ? textField(warrantyTerm, "effectiveDate") : handoverDate;
    const durationMonths = Number(textField(warrantyTerm, "durationMonths"));
    const endDate = textField(warrantyTerm, "endDate") || (startDate && Number.isInteger(durationMonths) && durationMonths > 0 ? warrantyExpiry(startDate, durationMonths) : "");
    if (startDate && endDate && endDate >= startDate) warranty = {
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
    batchCode: textField(equipment, "batchCode").normalize("NFC").toUpperCase(),
    ...(customerAdmin ? { customerAdmin } : {}),
    ...(textField(equipment, "sellerHandoverStatus") ? { sellerHandoverStatus: textField(equipment, "sellerHandoverStatus").toUpperCase() } : {}),
    ...(textField(equipment, "documentNo") ? { documentNo: textField(equipment, "documentNo") } : {}),
    ...(textField(equipment, "documentDate") ? { documentDate: textField(equipment, "documentDate") } : {}),
    ...(textField(equipment, "deliveryEvidence") ? { deliveryEvidence: textField(equipment, "deliveryEvidence") } : {}),
    ...(code ? { policyCode: code } : {}), ...(version ? { policyVersion: version } : {}),
    warranty: { status: warrantyStatus, ...(warrantyTerm ? { snapshot: warrantyTerm } : {}) },
    maintenance: { status: maintenanceStatus, ...(maintenanceTerm ? { snapshot: maintenanceTerm } : {}) },
  };
  return { warranty, maintenance, commitment, warrantyStatus, maintenanceStatus, warrantyTerm, maintenanceTerm, warrantyTermCount: warrantyTerms.length, maintenanceTermCount: maintenanceTerms.length };
}
type BulkHandoverProps = { close?: () => void; onImported?: () => void };
export function BulkHandoverPage(props: BulkHandoverProps) {
  const { profile } = useSession();
  return (
    <BulkHandoverForm
      key={`${getSessionGeneration()}:${profile?.id}`}
      storageKey={`pbl6.registration.bulk.${profile?.tenantId}.${profile?.id}`}
      {...props}
    />
  );
}
function BulkHandoverForm({ storageKey, close, onImported }: BulkHandoverProps & { storageKey: string }) {
  const generation = getSessionGeneration();
  const pending = useRef(false);
  const pendingErrors = useRef<Preview["rows"]>([]);
  const createdOrganization = useRef(emptyOrganizationChanges());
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
  const [importFileName, setImportFileName] = useState("");
  const [businessWorkbook, setBusinessWorkbook] = useState<BusinessWorkbook | null>(null);
  const [preparedWorkbookRows, setPreparedWorkbookRows] = useState<PreparedWorkbookRow[] | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null),
    [result, setResult] = useState<BulkResult | null>(null);
  const [organizationBeforeSubmit, setOrganizationBeforeSubmit] = useState<OrganizationChanges>(emptyOrganizationChanges);
  const [previewPage, setPreviewPage] = useState(1);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [operation, setOperation] = useState<"check" | "submit" | "recover" | null>(null),
    [error, setError] = useState(saved.error),
    [locked, setLocked] = useState(!!saved.command || !!saved.error);
  const busy = operation !== null;
  const resolvingBatch = operation === "submit" || operation === "recover";
  const [command, setCommand] = useState<BulkCommand | null>(
    saved.command,
  );
  function invalidate() {
    setPreview(null);
    setPreparedWorkbookRows(null);
    setError("");
    setPreviewPage(1);
    setErrorsOnly(false);
  }

  async function inspectBusinessWorkbook(workbook: BusinessWorkbook) {
    const customers = workbook["Khách hàng và cơ sở"] ?? [];
    const sourceRows = workbook["Thiết bị bàn giao"] ?? [];
    type CatalogueResolution = { row: number; valid: boolean; message?: string; serviceCommitment?: Record<string, unknown> & { warranty: { status: string; snapshot?: Record<string, string> }; maintenance: { status: string; snapshot?: Record<string, string> } } };
    let catalogueRows: CatalogueResolution[] = [];
    if (workbook['Model và bảo hành'] || sourceRows.some(row => textField(row, 'warrantySource') === 'CATALOGUE')) {
      const response = await api.asset<{ rows: CatalogueResolution[] }>('/service-catalogue/resolve', { method: 'POST', body: { rows: sourceRows.map((row, index) => ({
        ...workbookModel(row), sourceRow: workbookSourceRow(row, index), serialNumber: textField(row, 'serialNumber'),
        ...(textField(row, 'purchaseDate') ? { purchaseDate: textField(row, 'purchaseDate') } : {}),
        ...(textField(row, 'actualHandoverDate') ? { handoverDate: textField(row, 'actualHandoverDate') } : {}),
        ...(textField(row, 'maintenancePackageCode') ? { maintenancePackageCode: textField(row, 'maintenancePackageCode') } : {}),
        ...(textField(row, 'maintenancePackageRevision') ? { maintenancePackageRevision: textField(row, 'maintenancePackageRevision') } : {}),
      })) } });
      catalogueRows = response.rows;
    }
    const resolvedByLine = new Map(catalogueRows.map(row => [row.row, row]));
    const equipmentRows = sourceRows.map((row, index) => {
      const resolved = resolvedByLine.get(workbookSourceRow(row, index)), terms = resolved?.serviceCommitment;
      if (!terms) return row;
      return withWorkbookSourceRow({ ...row, warrantySource: 'CATALOGUE', policyCode: String(terms.policyCode ?? ''), policyVersion: String(terms.policyVersion ?? ''),
        warrantyStatus: terms.warranty.status, maintenanceStatus: terms.maintenance.status,
        ...Object.fromEntries(termGroups.flatMap(group => Object.entries(terms[group.prefix as 'warranty' | 'maintenance'].snapshot ?? {}).map(([key, value]) => [termColumn(group.prefix, key), value]))),
      }, workbookSourceRow(row, index));
    });
    const terms = workbook["Điều khoản dịch vụ"] ?? [];
    if (!equipmentRows.length || equipmentRows.length > 2000) throw new Error("Sheet Thiết bị bàn giao cần có từ 1 đến 2.000 dòng.");
    const [customerLookup, catalog] = await Promise.all([
      lookupWorkbookOrganizations(workbook),
      catalogPreview(equipmentRows.map((row, index) => ({ sourceRow: workbookSourceRow(row, index), modelCatalog: workbookModel(row),
        ...(textField(row, 'warrantySource').toUpperCase() === 'MODEL' ? { useModelWarranty: true } : {}) }))),
    ]);
    const catalogByLine = new Map(catalog.rows.map(row => [row.row, row]));
    const catalogIssues = new Map<string, CatalogIssue>();
    const customerDefs = new Map<string, SheetRow>();
    const siteDefs = new Map<string, SheetRow>();
    const customersBySiteCode = new Map<string, Set<string>>();
    const declarationErrors = new Map<string, string[]>();
    const primaryByCustomer = new Map<string, Set<string>>();
    const adminsByCustomer = new Map<string, Map<string, { name: string; email: string }>>();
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
      if (customerCode && siteCode) {
        const owners = customersBySiteCode.get(siteCode) ?? new Set<string>();
        owners.add(customerCode);
        customersBySiteCode.set(siteCode, owners);
      }
      const contactCode = textField(row, 'contactCode');
      const handoverContact = textField(row, 'handoverContact').toUpperCase();
      if (handoverContact && !['YES', 'NO'].includes(handoverContact)) errors.push(`${at}handoverContact: dùng YES hoặc NO.`);
      if (['contactName', 'contactPosition', 'contactPhone', 'contactEmail', 'handoverContact'].some(field => textField(row, field)) && !contactCode)
        errors.push(`${at}contactCode: bổ sung mã khi khai báo liên hệ.`);
      if (contactCode && !textField(row, 'contactName')) errors.push(`${at}contactName: bổ sung tên cho liên hệ đã khai báo mã.`);
      if (contactCode && handoverContact === 'YES') {
        const primary = primaryByCustomer.get(customerCode) ?? new Set<string>();
        primary.add(contactCode);
        primaryByCustomer.set(customerCode, primary);
      }
      const admin = { name: textField(row, 'customerAdminName'), email: textField(row, 'customerAdminEmail').toLowerCase() };
      if (admin.name || admin.email) {
        if (!admin.name || admin.name.length > 150 || admin.email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(admin.email)) {
          errors.push(`${at}customerAdminName,customerAdminEmail: bổ sung họ tên và email hợp lệ của quản trị viên.`);
        } else {
          const admins = adminsByCustomer.get(customerCode) ?? new Map();
          admins.set(keyOf(admin.name, admin.email), admin);
          adminsByCustomer.set(customerCode, admins);
        }
      }
      declarationErrors.set(key, [...(declarationErrors.get(key) ?? []), ...errors]);
    }
    const contactsByKey = new Map<string, SheetRow[]>();
    for (const row of customers) {
      if (!textField(row, 'contactCode')) continue;
      const key = keyOf(textField(row, 'customerCode'), textField(row, 'contactCode'));
      contactsByKey.set(key, [...(contactsByKey.get(key) ?? []), row]);
    }
    for (const definitions of contactsByKey.values()) {
      const signatures = new Set(definitions.map(row => keyOf(...['siteCode', 'contactName', 'contactEmail', 'contactPhone', 'contactPosition'].map(field => textField(row, field)), textField(row, 'handoverContact').toUpperCase())));
      if (signatures.size <= 1) continue;
      for (const row of definitions) {
        const key = keyOf(textField(row, 'customerCode'), textField(row, 'siteCode'));
        declarationErrors.set(key, [...(declarationErrors.get(key) ?? []), `Khách hàng và cơ sở · dòng ${workbookSourceRow(row, customers.indexOf(row))} · cột contactCode,contactName: CONFLICT; thống nhất thông tin cho cùng mã liên hệ.`]);
      }
    }
    const customerByCode = new Map(customerLookup.customers.map(row => [keyOf(row.code), row]));
    const siteByCode = new Map(customerLookup.sites.map(row => [keyOf(row.customerCode, row.code), row]));
    const existingSiteOwner = new Map(customerLookup.sites.map(row => [row.code, row.customerCode]));
    const locationByCode = new Map(customerLookup.locations.map(row => [keyOf(row.customerCode, row.siteCode, row.code ?? ""), row]));
    const locationDeclarations = new Map<string, Set<string>>();
    for (const row of equipmentRows) {
      for (const location of workbookLocations(row) ?? []) {
        if (!location.explicit) continue;
        const key = workbookLocationKey(row, location.code);
        const declarations = locationDeclarations.get(key) ?? new Set<string>();
        declarations.add(keyOf(location.type, location.name, location.parentCode));
        locationDeclarations.set(key, declarations);
      }
    }
    const identityGroups = new Map<string, Set<string>>();
    for (const row of equipmentRows) {
      const identity = keyOf(...['batchCode', 'customerCode', 'siteCode', 'locationCode', 'manufacturerCode', 'categoryCode', 'modelCode', 'assetCode', 'serialNumber', 'policyCode', 'policyVersion', 'warrantySource', 'warrantyStatus', 'maintenanceStatus'].map(field => textField(row, field)),
        ...termGroups.map(group => JSON.stringify(inlineServiceTerm(row, group))));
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
      if ((customersBySiteCode.get(siteCode)?.size ?? 0) > 1 && existingSiteOwner.get(siteCode) !== customerCode)
        errors.push(`siteCode: CONFLICT. Mã ${siteCode} được dùng cho nhiều khách hàng. Đặt mã cơ sở riêng cho từng khách.`);
      const admins = adminsByCustomer.get(customerCode);
      if (admins && admins.size > 1) errors.push('customerAdminName,customerAdminEmail: CONFLICT; cùng mã khách phải dùng một quản trị viên.');
      if ((primaryByCustomer.get(customerCode)?.size ?? 0) > 1) errors.push('handoverContact: CONFLICT; mỗi khách chỉ được khai báo một liên hệ chính.');
      const manufacturerCode = textField(row, "manufacturerCode"), categoryCode = textField(row, "categoryCode"), modelCode = textField(row, "modelCode");
      const assetCode = textField(row, "assetCode"), serialNumber = textField(row, "serialNumber");
      const deliveryMethod = textField(row, "deliveryMethod").toUpperCase();
      const sellerState = textField(row, "sellerHandoverStatus").toUpperCase();
      const warrantySource = textField(row, 'warrantySource').toUpperCase();
      const useModelWarranty = warrantySource === 'MODEL';
      if (warrantySource && !['FILE', 'CATALOGUE'].includes(warrantySource)) errors.push('warrantySource: dùng CATALOGUE để lấy bảo hành từ danh mục model đã nhập.');
      const catalogueResolution = resolvedByLine.get(workbookSourceRow(row, index));
      if (catalogueResolution && !catalogueResolution.valid) errors.push(`modelCode,serialNumber,maintenancePackageCode: ${catalogueResolution.message}`);
      if (useModelWarranty && !textField(row, 'purchaseDate')) errors.push('purchaseDate: bổ sung ngày mua cho hồ sơ dùng bảo hành theo model.');
      for (const field of ['batchCode', 'customerCode', 'siteCode', 'manufacturerCode', 'categoryCode', 'modelCode', 'assetCode', 'serialNumber']) {
        if (!textField(row, field)) errors.push(`${field}: bổ sung mã bắt buộc.`);
      }
      if (!siteDefs.has(keyOf(customerCode, siteCode))) errors.push("Không tìm thấy khai báo khách và cơ sở tương ứng trong sheet Khách hàng và cơ sở.");
      if (!['STORE', 'CUSTOMER_SITE'].includes(deliveryMethod)) errors.push("deliveryMethod phải là STORE hoặc CUSTOMER_SITE.");
      if ("sellerHandoverStatus" in row && !["DELIVERED", "PENDING"].includes(sellerState)) errors.push("sellerHandoverStatus phải là DELIVERED hoặc PENDING.");
      if (sellerState === "PENDING" && textField(row, "actualHandoverDate")) errors.push("sellerHandoverStatus,actualHandoverDate: hồ sơ chờ giao phải để trống ngày giao thực tế.");
      if (sellerState === "DELIVERED" && !textField(row, "actualHandoverDate")) errors.push("actualHandoverDate: dòng đã giao cần ngày bàn giao thực tế.");
      if (deliveryMethod === "STORE" && (textField(row, "installationDate") || textField(row, "commissionedDate"))) {
        errors.push("installationDate,commissionedDate: chỉ ghi khi bàn giao tại cơ sở.");
      }
      for (const field of ['documentDate', 'purchaseDate', 'actualHandoverDate', 'installationDate', 'commissionedDate']) {
        const value = textField(row, field);
        if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) errors.push(`${field} phải theo YYYY-MM-DD.`);
      }
      const line = workbookSourceRow(row, index);
      const catalogRow = catalogByLine.get(line);
      if (!catalogRow) throw new Error("Không nhận được kết quả đối chiếu danh mục cho dòng " + line + ".");
      if (!catalogRow.valid && manufacturerCode && categoryCode && modelCode) {
        const entered = [manufacturerCode, categoryCode, modelCode].join(" / ");
        const key = keyOf(entered, catalogRow.message);
        const group = catalogIssues.get(key) ?? { entered, reason: catalogRow.message, count: 0 };
        group.count++;
        catalogIssues.set(key, group);
        errors.push(`Thiết bị bàn giao · dòng ${line} · cột ${catalogRow.column}: ${catalogRow.classification === "CONFLICT" ? "CONFLICT; " : ""}${catalogRow.message}`);
      }
      const cRow = customers.find(candidate => textField(candidate, "customerCode") === customerCode);
      const customer = customerByCode.get(keyOf(customerCode));
      if (customer && cRow && customer.name !== textField(cRow, 'customerName')) errors.push('customerName: CONFLICT; mã khách đã có tên khác trong Organization.');
      if (customer && customer.status !== 'ACTIVE') errors.push("Khách hàng đã ngừng hoạt động.");
      if (!customer && !cRow) errors.push("Khách chưa có trong Organization và thiếu dữ liệu để tạo mới.");
      const site = siteByCode.get(keyOf(customerCode, siteCode));
      if (site && site.status !== 'ACTIVE') errors.push("Cơ sở đã ngừng hoạt động.");
      const locationCode = textField(row, "locationCode");
      const locationName = textField(row, "locationName");
      const location = locationCode ? locationByCode.get(keyOf(customerCode, siteCode, locationCode)) : undefined;
      const path = workbookLocations(row);
      if (!path) errors.push("locationPath: dùng LOẠI|MÃ|TÊN theo từng cấp, ngăn cách bằng >; vị trí cuối phải khớp locationCode và locationName.");
      for (const node of path ?? []) {
        const key = workbookLocationKey(row, node.code);
        const existing = locationByCode.get(key);
        const parent = node.parentCode ? locationByCode.get(workbookLocationKey(row, node.parentCode)) : null;
        if ((locationDeclarations.get(key)?.size ?? 0) > 1 || (existing && node.explicit && (
          existing.name !== node.name || existing.type !== node.type || (existing.parentId ?? null) !== (parent?.id ?? null) || (node.parentCode && !parent)
        ))) errors.push(`locationPath: CONFLICT; kiểm tra tên, loại và vị trí cha của mã ${node.code} trong cơ sở.`);
      }
      if (!locationCode && locationName) errors.push("locationCode: bổ sung mã khi đã khai báo tên vị trí.");
      if (locationCode && !location && !locationName && !textField(row, "locationPath")) errors.push("locationName: bổ sung tên để tạo vị trí mới.");
      if (location?.name && locationName && location.name !== locationName) errors.push("locationName: CONFLICT; mã vị trí đã có tên khác.");
      let service: ReturnType<typeof makeWorkbookServiceChoices>;
      try { service = makeWorkbookServiceChoices(row, terms, admins?.values().next().value); }
      catch {
        const termIndex = terms.findIndex(term => textField(term, 'policyCode') === textField(row, 'policyCode') && textField(term, 'policyVersion') === textField(row, 'policyVersion') && textField(term, 'serviceType') === 'WARRANTY');
        errors.push(inlineServiceTerm(row, termGroups[0])
          ? 'warrantyEffectiveDate,warrantyEndDate,warrantyDurationMonths: sửa ngày hoặc thời hạn bảo hành của thiết bị.'
          : `Điều khoản dịch vụ · dòng ${termIndex >= 0 ? workbookSourceRow(terms[termIndex], termIndex) : 2} · cột effectiveDate,endDate,durationMonths: sửa ngày hoặc thời hạn hợp lệ.`);
        service = makeWorkbookServiceChoices({ ...row, warrantyStatus: 'UNKNOWN', maintenanceStatus: 'UNKNOWN' }, []);
      }
      if (catalogueResolution?.serviceCommitment) service.commitment = {
        ...service.commitment, ...catalogueResolution.serviceCommitment,
        batchCode: textField(row, 'batchCode').normalize('NFC').toUpperCase(),
        ...(admins?.values().next().value ? { customerAdmin: admins.values().next().value } : {}),
        ...(textField(row, 'documentNo') ? { documentNo: textField(row, 'documentNo') } : {}),
        ...(textField(row, 'documentDate') ? { documentDate: textField(row, 'documentDate') } : {}),
        ...(textField(row, 'deliveryEvidence') ? { deliveryEvidence: textField(row, 'deliveryEvidence') } : {}),
        sellerHandoverStatus: sellerState,
      } as typeof service.commitment;
      if (useModelWarranty && (textField(row, 'warrantyStatus') || service.warrantyTermCount ||
        termGroups[0].fields.some(field => textField(row, termColumn('warranty', field))))) {
        errors.push('warrantySource,warrantyStatus: để trống điều khoản bảo hành riêng khi dùng MODEL.');
      }
      if (!useModelWarranty && !textField(row, "warrantyStatus")) {
        errors.push("warrantyStatus: ghi rõ điều khoản của hồ sơ theo định dạng đang hỗ trợ.");
      }
      if ((service.warrantyStatus === "YES" || service.maintenanceStatus === "YES")
          && (!textField(row, "policyCode") || !textField(row, "policyVersion"))) {
        errors.push("policyCode,policyVersion: bổ sung mã và phiên bản của điều khoản đã chốt.");
      }
      if (!['YES', 'NO', 'UNKNOWN'].includes(service.warrantyStatus)) errors.push("warrantyStatus phải là YES, NO hoặc UNKNOWN.");
      if (!['YES', 'NO', 'UNKNOWN'].includes(service.maintenanceStatus)) errors.push("maintenanceStatus phải là YES, NO hoặc UNKNOWN.");
      if (catalog.capabilities?.recordWarranty === false && (useModelWarranty || service.warranty.mode !== 'UNCONFIRMED'))
        errors.push("warrantyStatus: tài khoản thiếu quyền ghi nhận bảo hành.");
      if (catalog.capabilities?.recordMaintenance === false && service.maintenance.mode !== 'UNCONFIRMED')
        errors.push("maintenanceStatus: cần tài khoản Quản lý dịch vụ để ghi nhận quyết định bảo trì.");
      if (service.warrantyStatus === 'YES' && service.warrantyTermCount !== 1) errors.push("Cần đúng một điều khoản WARRANTY khớp policyCode và policyVersion.");
      if (service.maintenanceStatus === 'YES' && service.maintenanceTermCount !== 1) errors.push("policyCode,policyVersion: cần đúng một điều khoản MAINTENANCE; đối chiếu sheet Điều khoản dịch vụ.");
      if (service.warrantyStatus === 'YES' && service.warranty.mode !== 'CREATE' && sellerState !== 'PENDING') errors.push("Điều khoản bảo hành thiếu ngày hiệu lực hoặc hạn kết thúc hợp lệ.");
      const modelId = catalogRow.valid ? catalogRow.modelId : undefined;
      const assetKey = keyOf(assetCode).toLowerCase(), serialKey = keyOf(modelId ?? keyOf(manufacturerCode, categoryCode, modelCode), serialNumber).toLowerCase();
      if ((identityGroups.get(keyOf('asset', assetCode).toLowerCase())?.size ?? 0) > 1 || (identityGroups.get(keyOf('serial', manufacturerCode, categoryCode, modelCode, serialNumber).toLowerCase())?.size ?? 0) > 1) errors.push('assetCode,modelCode,serialNumber,customerCode: CONFLICT; định danh máy có nhiều chủ sở hữu hoặc nội dung khác nhau trong workbook.');
      if (seenAsset.has(assetKey) || seenSerial.has(serialKey)) errors.push("Trùng mã tài sản hoặc model + serial trong workbook.");
      seenAsset.add(assetKey); seenSerial.add(serialKey);
      prepared.push({
        source: row,
        row: workbookSourceRow(row, index),
        ...(customer?.id ? { customerId: customer.id } : {}),
        ...(site?.id ? { siteId: site.id } : {}),
        ...(location?.id ? { locationId: location.id } : {}),
        warranty: service.warranty,
        modelWarranty: catalogRow.valid ? catalogRow.modelWarranty : undefined,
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
        const columns = [...new Set([...equipmentColumns, "locationPath", "sellerHandoverStatus", "customerAdminName", "customerAdminEmail"])].filter(column => message.includes(column));
        return {
          sheet: declaration?.[1] ?? 'Thiết bị bàn giao',
          row: declaration ? Number(declaration[2]) : row.row,
          column: declaration?.[3] ?? (columns.length ? columns.join(',') : 'customerCode,siteCode,manufacturerCode,categoryCode,modelCode,assetCode,serialNumber,policyCode,policyVersion'),
          message: declaration ? message.slice(declaration[0].length).trim() : message,
          suggestion: 'Sửa cột theo thông báo rồi tải lại tệp.',
        };
      });
      return { row: row.row, valid: !issues.length, classification: row.classification, sheet: 'Thiết bị bàn giao', issues,
        column: issues.map(issue => issue.column).join('; '), message: row.errors.join(' ') || undefined,
        suggestion: issues[0]?.suggestion };
    });
    const creates = { manufacturers: new Set<string>(), categories: new Set<string>(), models: new Set<string>(), links: new Set<string>() };
    for (const row of rows) {
      const entry = catalogByLine.get(row.row);
      if (!row.valid || !entry?.valid) continue;
      const label = [entry.manufacturerCode, entry.categoryCode, entry.modelCode].join(" / ");
      if (entry.createManufacturer) creates.manufacturers.add(entry.manufacturerCode);
      if (entry.createCategory) creates.categories.add(entry.categoryCode);
      if (entry.createModel) creates.models.add(label);
      if (entry.linkModel) creates.links.add(label);
    }
    setPreview({
      valid: rows.every(row => row.valid), count: rows.length, rows, catalogIssues: [...catalogIssues.values()],
      catalogChanges: { manufacturers: [...creates.manufacturers], categories: [...creates.categories], models: [...creates.models], links: [...creates.links] },
    });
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
        createdOrganization.current.customers.push({ id: created.id, code, name: created.name });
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
        createdOrganization.current.sites.push({ id: created.id, code: created.code, name: textField(row, "siteName"), customerId: customer.id, context: customer.name });
      } catch (error) {
        await lookupAgain();
        if (!siteByCode.has(key)) {
          if (error instanceof ApiError && error.code === "UNIQUE_VIOLATION")
            throw new WorkbookSiteCodeConflict(`Mã cơ sở ${textField(row, "siteCode")} đã được sử dụng trong doanh nghiệp. Kiểm tra mã của khách ${textField(row, "customerCode")}.`);
          throw error;
        }
      }
    }
    for (const row of workbook["Thiết bị bàn giao"] ?? []) {
      const customerCode = textField(row, "customerCode"), siteCode = textField(row, "siteCode");
      const path = workbookLocations(row);
      if (!path) throw new Error("locationPath: cây vị trí không hợp lệ.");
      const site = siteByCode.get(keyOf(customerCode, siteCode));
      if (!site) throw new Error("Không xác định được cơ sở " + siteCode + " để tạo vị trí.");
      for (const node of path) {
        const key = workbookLocationKey(row, node.code);
        const parent = node.parentCode ? locationByCode.get(workbookLocationKey(row, node.parentCode)) : null;
        if (node.parentCode && !parent) throw new Error(`locationPath: chưa tìm thấy vị trí cha ${node.parentCode}.`);
        if (!locationByCode.has(key)) {
          try {
            const created = await api.organization<OrgLookups["locations"][number]>("/sites/" + site.id + "/locations", {
              method: "POST", body: { code: node.code, name: node.name, type: node.type, ...(parent ? { parentId: parent.id } : {}) },
            });
            locationByCode.set(key, { ...created, customerCode, siteCode });
            createdOrganization.current.locations.push({ id: created.id, code: node.code, name: node.name, customerId: site.customerId, context: siteCode });
          } catch (error) {
            await lookupAgain();
            if (!locationByCode.has(key)) throw error;
          }
        }
        const location = locationByCode.get(key);
        if (!location || location.status !== "ACTIVE" ||
          (node.explicit && (location.name !== node.name || location.type !== node.type || (location.parentId ?? null) !== (parent?.id ?? null)))) {
          throw new Error(`locationPath: kiểm tra loại, tên, trạng thái và vị trí cha của mã ${node.code}.`);
        }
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
        createdOrganization.current.contacts.push({ id: created.id, code: created.code, name: textField(row, "contactName"), customerId: customer.id, context: customer.name });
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
      const primary = textField(row, 'handoverContact').toUpperCase();
      if (textField(row, 'contactCode') && (!contact || (contact.name !== undefined && contact.name !== textField(row, 'contactName')) || (contact.customerSiteId && contact.customerSiteId !== site.id) || (textField(row, 'contactEmail') && contact.email !== textField(row, 'contactEmail')) || (textField(row, 'contactPhone') && contact.phone !== textField(row, 'contactPhone')) || (textField(row, 'contactPosition') && contact.position !== textField(row, 'contactPosition')) || (primary && contact.isPrimary !== undefined && contact.isPrimary !== (primary === 'YES')))) throw new Error('contactCode: CONFLICT; đối chiếu liên hệ trong Organization.');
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
        const siteConflict = cause instanceof WorkbookSiteCodeConflict;
        orgErrors.push({ row: item.row, sheet: 'Thiết bị bàn giao', column: siteConflict ? 'siteCode' : 'customerCode,siteCode,contactCode,locationCode', valid: false, classification: 'CONFLICT', message: errorText(cause),
          suggestion: siteConflict ? 'Dùng mã cơ sở riêng trong doanh nghiệp rồi nhập lại.' : 'Đối chiếu các mã trong dữ liệu khách hàng. Sửa dòng liên quan rồi nhập lại.' });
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
      if (!customer || !site || (locationCode && !location)) throw new Error("Không hoàn tất đối chiếu khách hàng và cơ sở ở dòng thiết bị " + item.row + ".");
      return {
        sheet: "Thiết bị bàn giao",
        sourceRow: item.row,
        modelCatalog: workbookModel(source),
        customerId: customer.id,
        customerSiteId: site.id,
        ...(location?.id ? { locationId: location.id } : {}),
        assetCode: textField(source, "assetCode"),
        serialNumber: textField(source, "serialNumber"),
        deliveryMethod: textField(source, "deliveryMethod").toUpperCase(),
        ...(textField(source, "purchaseDate") ? { purchaseDate: textField(source, "purchaseDate") } : {}),
        ...(textField(source, "actualHandoverDate") ? { handoverDate: textField(source, "actualHandoverDate") } : {}),
        ...(textField(source, "installationDate") ? { installationDate: textField(source, "installationDate") } : {}),
        ...(textField(source, "commissionedDate") ? { commissionedDate: textField(source, "commissionedDate") } : {}),
        ...(textField(source, "displayName") ? { displayName: textField(source, "displayName") } : {}),
        warranty: item.warranty,
        ...(item.modelWarranty ? { modelWarrantyRevisionId: item.modelWarranty.id } : {}),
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
  async function readFile(file: File) {
    const readId = ++fileRead.current;
    setBusinessWorkbook(null);
    setImportFileName("");
    createdOrganization.current = emptyOrganizationChanges();
    setOrganizationBeforeSubmit(emptyOrganizationChanges());
    invalidate();
    if (file.size > 5000000) { setError("Chọn tệp không quá 5 MB."); return; }
    const name = file.name.toLowerCase();
    try {
      const workbook = name.endsWith(".csv")
        ? csvToWorkbook(await parseCsvFile(file))
        : name.endsWith(".xlsx") ? await parseXlsxWorkbook(file) : null;
      if (!workbook?.["Khách hàng và cơ sở"] || !workbook["Thiết bị bàn giao"] || (!workbook["Điều khoản dịch vụ"] && !workbook['Model và bảo hành'] && !workbook['Thiết bị bàn giao'].some(row => textField(row, 'warrantySource') === 'CATALOGUE'))) {
        throw new Error("Chọn CSV hoặc XLSX có đủ dữ liệu theo mẫu tải trong cửa sổ này.");
      }
      if (readId !== fileRead.current || generation !== getSessionGeneration()) return;
      setBusinessWorkbook(workbook);
      setImportFileName(file.name);
    } catch (cause) {
      if (readId === fileRead.current && generation === getSessionGeneration()) setError(errorText(cause));
    }
  }
  async function check(event: FormEvent) {
    event.preventDefault();
    if (!businessWorkbook || busy || locked) return;
    setOperation("check");
    setError("");
    setPreview(null);
    setErrorsOnly(false);
    setPreviewPage(1);
    try {
      await inspectBusinessWorkbook(businessWorkbook);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setOperation(null);
    }
  }
  async function submit() {
    if (pending.current || getSessionGeneration() !== generation) return;
    if (!command && (!businessWorkbook || !preparedWorkbookRows)) return;
    const hadCommand = !!command;
    pending.current = true;
    setOperation("submit");
    setError("");
    let activeCommand = command;
    try {
      if (!activeCommand) {
        if (!businessWorkbook || !preparedWorkbookRows) throw new Error("Hãy kiểm tra dữ liệu trước khi xác nhận.");
        const mappedRows = new Map(preparedWorkbookRows.filter(row => !row.errors.length && row.modelWarranty)
          .map(row => [row.row, row]));
        if (mappedRows.size) {
          const current = await catalogPreview([...mappedRows.values()].map(row => ({
            sourceRow: row.row, modelCatalog: workbookModel(row.source), useModelWarranty: true,
          })));
          if (current.rows.length !== mappedRows.size || current.rows.some(row =>
            !row.valid || row.modelWarranty?.id !== mappedRows.get(row.row)?.modelWarranty?.id)) {
            invalidate();
            throw new Error('Chính sách bảo hành đã thay đổi. Bấm Kiểm tra danh sách để xem lại trước khi nhập.');
          }
        }
        const body = await workbookRequestBody(businessWorkbook, preparedWorkbookRows);

        const verified = await api.asset<Preview>("/bulk-handovers/preview", { method: "POST", body });
        const columnNames: Record<string, string> = { modelId: 'manufacturerCode,categoryCode,modelCode', customerId: 'customerCode', customerSiteId: 'siteCode', locationId: 'locationCode', handoverDate: 'actualHandoverDate', warranty: 'warrantySource,warrantyStatus', maintenance: 'maintenanceStatus,policyCode,policyVersion' };
        verified.rows = verified.rows.map(row => ({ ...row, column: row.column?.split(',').map(column => columnNames[column] ?? column).join(',') }));
        pendingErrors.current = [...pendingErrors.current, ...verified.rows.filter(row => !row.valid)];
        setPreview(current => current ? { ...current, valid: verified.valid && current.valid, rows: current.rows.map(row => verified.rows.find(item => item.row === row.row) ?? row) } : verified);
        if (!verified.rows.some(row => row.valid)) throw new Error('Không còn dòng hợp lệ sau đối chiếu backend.');
        const errors = pendingErrors.current.map(row => {
          const source = preparedByLine.get(row.row);
          return { ...row, assetCode: source && textField(source, "assetCode"), serialNumber: source && textField(source, "serialNumber") };
        });
        activeCommand = { key: crypto.randomUUID(), body, errors, createdOrganization: createdOrganization.current };
        sessionStorage.setItem(storageKey, JSON.stringify(activeCommand));
        setCommand(activeCommand);
        setLocked(true);
      }
    } catch (cause) {
      setOrganizationBeforeSubmit({ ...createdOrganization.current });
      setError(errorText(cause));
      pending.current = false;
      setOperation(null);
      return;
    }
    try {
      const value = await api.asset<BulkResult>("/bulk-handovers", {
        method: "POST",
        headers: { "Idempotency-Key": activeCommand.key },
        body: activeCommand.body,
      });
      if (generation === getSessionGeneration()) {
        setResult(importResult(value, activeCommand));
        sessionStorage.removeItem(storageKey);
        onImported?.();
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
      setOperation(null);
    }
  }
  async function recover() {
    if (!command || pending.current || getSessionGeneration() !== generation) return;
    pending.current = true;
    setOperation("recover");
    setError("");
    try {
      const value = await api.asset<BulkResult>(`/bulk-handovers/${command.key}`);
      if (generation !== getSessionGeneration()) return;
      setResult(importResult(value, command));
      sessionStorage.removeItem(storageKey);
      onImported?.();
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 404
          ? "Chưa có kết quả lô. Bạn có thể gửi lại đúng lô bằng nút bên dưới; hệ thống giữ nguyên mã chống trùng."
          : errorText(cause),
      );
    } finally {
      pending.current = false;
      setOperation(null);
    }
  }
  const preparedByLine = new Map(preparedWorkbookRows?.map(row => [row.row, row.source]));
  const previewRows = preview?.rows ?? [];
  const validCount = previewRows.filter(row => row.valid).length;
  const invalidCount = previewRows.length - validCount;
  const filteredRows = errorsOnly ? previewRows.filter(row => !row.valid) : previewRows;
  const page = Math.min(previewPage, Math.max(1, Math.ceil(filteredRows.length / 20)));
  const currentRows = filteredRows.slice((page - 1) * 20, page * 20);
  const resultRows = result?.rows ?? [];
  const newDevices = resultRows.filter(row => row.valid && row.classification === "NEW");
  const duplicates = resultRows.filter(row => row.classification === "DUPLICATE" || (row.valid && row.classification === "EXISTING"));
  const issues = resultRows.filter(row => !row.valid && row.classification !== "DUPLICATE");
  const registrationsById = new Map(result?.registrations.map(row => [row.id, row]));
  const organization = result?.createdOrganization ?? command?.createdOrganization ?? organizationBeforeSubmit;
  const organizationGroups = [
    { label: "Khách hàng đã tạo", countLabel: "khách hàng mới", rows: organization.customers.map(row => ({ ...row, path: `/app/customers/${row.id}` })) },
    { label: "Cơ sở đã tạo", countLabel: "cơ sở mới", rows: organization.sites.map(row => ({ ...row, path: `/app/customers/${row.customerId}#section=sites` })) },
    { label: "Vị trí đã tạo", countLabel: "vị trí mới", rows: organization.locations.map(row => ({ ...row, path: `/app/customers/${row.customerId}#section=sites` })) },
    { label: "Liên hệ đã tạo", countLabel: "liên hệ mới", rows: organization.contacts.map(row => ({ ...row, path: `/app/customers/${row.customerId}` })) },
  ];
  const catalog = result?.catalogChanges;
  const catalogGroups = catalog ? [
    { label: "Hãng đã tạo", countLabel: "hãng mới", rows: catalog.manufacturers.map(row => ({ ...row, path: `/app/equipment-models?view=manufacturers&q=${encodeURIComponent(row.code)}` })) },
    { label: "Loại đã tạo", countLabel: "loại mới", rows: catalog.categories.map(row => ({ ...row, path: `/app/equipment-models?view=categories&q=${encodeURIComponent(row.code)}` })) },
    { label: "Model đã tạo", countLabel: "model mới", rows: catalog.models.map(row => ({ ...row, path: `/app/equipment-models/${row.id}` })) },
    { label: "Model được cập nhật liên kết", countLabel: "model đã cập nhật", rows: catalog.linkedModels.map(row => ({ ...row, path: `/app/equipment-models/${row.id}` })) },
  ] : [];
  const warrantyGroup = { label: "Bảo hành đã tạo", countLabel: "bảo hành mới", rows: (result?.createdWarranties ?? []).map(row => ({
    id: row.id, code: row.serialNumber, name: row.assetCode, path: `/app/equipment/${row.equipmentId}`, context: `${row.startDate} – ${row.endDate}`,
  })) };
  const body = (
    <div className="bulk-import">
      {!result && resolvingBatch && (
        <p role="status" className="bulk-import__muted">
          {operation === "submit" ? "Đang nhập lô thiết bị…" : "Đang kiểm tra kết quả lô…"}
        </p>
      )}
      {!result && !resolvingBatch && !command && (
        <form onSubmit={(event) => void check(event)} className="bulk-import__form">
          <fieldset disabled={busy || locked}>
            <label className="bulk-import__file">
              <input
                type="file"
                aria-label="Chọn tệp CSV hoặc XLSX"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) return readFile(file);
                }}
              />
              <span className="ws-button ws-button--secondary" aria-hidden="true">{importFileName ? "Đổi tệp" : "Chọn tệp"}</span>
              <span className="bulk-import__file-info">
                <strong>{importFileName || "Tệp CSV hoặc XLSX"}</strong>
                <small>{importFileName
                  ? `${businessWorkbook?.["Thiết bị bàn giao"]?.length ?? 0} dòng thiết bị`
                  : "Tối đa 5 MB và 2.000 dòng"}</small>
              </span>
            </label>
            <div className="bulk-import__templates">
              <button type="button" className="ws-button ws-button--secondary" onClick={downloadHandoverCsv}>Tải mẫu CSV · 50 máy</button>
              <button type="button" className="ws-button ws-button--secondary" onClick={() => downloadHandoverWorkbook()}>Tải mẫu XLSX trống</button>
              <button type="button" className="ws-button ws-button--secondary" onClick={() => downloadHandoverWorkbook(true)}>Tải XLSX · 50 máy</button>
            </div>
            <details>
              <summary>Quy tắc điền file</summary>
              <p>Mỗi mã cơ sở chỉ thuộc một khách hàng trong doanh nghiệp. Ví dụ KH-001-CS-01 và KH-002-CS-01.</p>
              <p>Mỗi thiết bị cần mã hãng, mã loại, mã model, mã tài sản và số sê-ri. Model phải có trong danh mục trước khi tiếp nhận; serial được ghi nhận ở bước bàn giao.</p>
              <p>Dùng hai file: nhập file 01 Model và bảo hành ở trang Chính sách &amp; gói dịch vụ trước; tự tạo gói bảo trì cho model, sau đó nhập file 02 Khách hàng và cơ sở, Thiết bị bàn giao để tiếp nhận. Ghi ngày theo YYYY-MM-DD; giữ số sê-ri và điện thoại dạng văn bản.</p>
              <p>Điền hình thức và trạng thái bàn giao theo dữ liệu bên bán. Dùng STORE hoặc CUSTOMER_SITE cho hình thức, DELIVERED hoặc PENDING cho trạng thái. Hồ sơ chờ giao để trống ngày giao thực tế.</p>
              <p>Dùng cùng họ tên và email quản trị viên cho mọi cơ sở của một khách. Cây vị trí ghi theo thứ tự từ cha tới con, ví dụ AREA|KT|Khu kỹ thuật&gt;ROOM|P01|Phòng 01.</p>
              <p>Bảo hành lấy từ danh mục đã nhập. Điền maintenancePackageCode và maintenancePackageRevision của gói bên bán đã chọn; để trống mã gói nếu không kèm bảo trì. Chu kỳ, giá và công việc lấy từ gói đã lưu. CSV cũ chỉ dùng để đối chiếu các serial đã có.</p>
              <Link to="/app/service-catalogue">Mở Chính sách &amp; gói dịch vụ</Link>
            </details>
          </fieldset>
          <div className="bulk-import__check">
            <button className="ws-button" disabled={busy || locked || !businessWorkbook}>
              {operation === "check" ? "Đang kiểm tra…" : "Kiểm tra danh sách"}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="m1-error">
          {error}
        </p>
      )}
      {!result && error && organizationGroups.some(group => group.rows.length) && <section className="bulk-import__notice">
        <h4>Dữ liệu khách hàng đã lưu</h4>
        <ImportCreatedGroups groups={organizationGroups} />
      </section>}
      {preview && !result && !resolvingBatch && !command && (
        <section className="bulk-import__results" aria-label="Kết quả đối chiếu">
          <div className="bulk-import__results-header">
            <h3>Kết quả đối chiếu</h3>
            <div className="bulk-import__counts" role="status">
              <span data-tone="valid">{validCount} hợp lệ</span>
              <span data-tone="invalid">{invalidCount} cần sửa</span>
            </div>
          </div>
          {preview.catalogIssues && preview.catalogIssues.length > 0 && (
            <aside className="bulk-import__notice">
              <h4>Cần đối chiếu danh mục</h4>
              <ul className="bulk-import__catalog">
                {preview.catalogIssues.map(issue => (
                  <li key={keyOf(issue.entered, issue.reason)}>
                    <strong>{issue.entered}</strong>
                    <span>{issue.count} dòng · {issue.reason}</span>
                  </li>
                ))}
              </ul>
              <p>Sửa mã hoặc tên trong tệp rồi kiểm tra lại. Bạn có thể đối chiếu với <Link to="/app/equipment-models">danh mục model</Link>.</p>
            </aside>
          )}
          {preview.catalogChanges && Object.values(preview.catalogChanges).some(items => items.length > 0) && (
            <details className="bulk-import__notice">
              <summary>Danh mục sẽ cập nhật khi xác nhận</summary>
              <ul className="bulk-import__catalog">
                {([
                  ["Hãng mới", preview.catalogChanges.manufacturers],
                  ["Loại mới", preview.catalogChanges.categories],
                  ["Model mới", preview.catalogChanges.models],
                  ["Model bổ sung liên kết hãng hoặc loại", preview.catalogChanges.links],
                ] as const).filter(([, items]) => items.length).map(([label, items]) => (
                  <li key={label}><strong>{items.length} {label.toLowerCase()}</strong><span>{items.join(", ")}</span></li>
                ))}
              </ul>
            </details>
          )}
          {validCount === 0 && <p className="bulk-import__muted">Chưa thể tạo hồ sơ. Sửa các dòng bên dưới rồi chọn lại tệp.</p>}
          {validCount > 0 && invalidCount > 0 && (
            <label className="bulk-import__filter">
              <input type="checkbox" checked={errorsOnly} onChange={event => {
                setErrorsOnly(event.target.checked);
                setPreviewPage(1);
              }} />
              Chỉ hiện dòng cần sửa
            </label>
          )}
          {preparedWorkbookRows && <details className="bulk-import__notice"><summary>Điều khoản sẽ áp dụng theo lô/model</summary><ul>
            {groupWorkbookCommitments(preparedWorkbookRows).map(([key, rows]) => <li key={key}>
              Lô {String(rows[0].serviceCommitment.batchCode)} · {textField(rows[0].source, 'customerCode')} · {textField(rows[0].source, 'modelCode')} · {rows.length} thiết bị
              {' — '}Bảo hành: {textField(rows[0].source, 'warrantyStatus')}; bảo trì: {textField(rows[0].source, 'maintenanceStatus')}
            </li>)}
          </ul><p>Cùng model ở lô khác có thể áp dụng điều khoản khác. Mã lô được giữ nguyên khi nhập bổ sung.</p></details>}
          <ul className="bulk-import__rows" aria-label="Các dòng thiết bị">
            {currentRows.map(row => {
              const source = preparedByLine.get(row.row);
              const policy = preparedWorkbookRows?.find(item => item.row === row.row)?.modelWarranty;
              const issue = row.issues?.[0];
              return (
                <li className="bulk-import__row" key={row.row}>
                  <span className="bulk-import__line">Dòng {row.row}</span>
                  <div className="bulk-import__machine">
                    <strong>{source?.assetCode || "Thiết bị"}</strong>
                    {source && <small>{[source.serialNumber, source.modelCode].filter(Boolean).join(" · ")}</small>}
                    {source && <small>{[source.customerName || source.customerCode, source.siteCode].filter(Boolean).join(" · ")}</small>}
                    {source?.locationName && <small>{source.locationName}</small>}
                    {policy && <small>{policy.name} · v{policy.revision} · {policy.durationMonths} tháng</small>}
                  </div>
                  <div className="bulk-import__detail">
                    {row.valid
                      ? <span className="bulk-import__valid">{row.classification === "EXISTING" ? "Đã có hồ sơ" : "Hợp lệ"}</span>
                      : <>
                          <p>{issue?.message || row.message || "Cần đối chiếu dữ liệu."}</p>
                          {issue && (issue.sheet !== row.sheet || issue.row !== row.row) && <small>{issue.sheet} · dòng {issue.row}</small>}
                          {issue?.column && <small>Cột {issue.column.split(/,\s*/).join(", ")}</small>}
                          {!issue && row.column && <small>Cột {row.column.split(/,\s*/).join(", ")}</small>}
                          {issue && (row.issues?.length ?? 0) > 1 && (
                            <details>
                              <summary>Xem tất cả lỗi của dòng</summary>
                              <ul>{row.issues?.map((entry, index) => (
                                <li key={index}>{entry.sheet} · dòng {entry.row} · {entry.column.split(/,\s*/).join(", ")} · {entry.message}</li>
                              ))}</ul>
                            </details>
                          )}
                        </>}
                  </div>
                </li>
              );
            })}
          </ul>
          {filteredRows.length > 20 && <DirectoryPagination page={page} total={filteredRows.length} label="dòng" onChange={setPreviewPage} />}
          {validCount > 0 && !locked && (
            <footer className="bulk-import__confirm">
              <span>Thiết bị được lưu theo dữ liệu bên bán.</span>
              <button type="button" className="ws-button" disabled={busy} onClick={() => void submit()}>
                {`Xác nhận ${validCount} dòng hợp lệ`}
              </button>
            </footer>
          )}
        </section>
      )}
      {locked && !result && !busy && command && (
        <section className="m1-card minh-ux-card">
          <h2>Kiểm tra lô đang chờ kết quả</h2>
          <p className="bulk-import__muted">Kiểm tra lô đã tạo hoặc gửi lại cùng mã lô để tránh tạo dữ liệu trùng.</p>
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
        <section className="bulk-import__results" aria-label="Kết quả nhập lô">
          <div className="bulk-import__results-header">
            <h3>Kết quả nhập lô</h3>
            {result.autoPlanning && <p role="status">{result.autoPlanning.status === 'READY' ? `Đã đối chiếu gói: ${result.autoPlanning.planned ?? 0} kế hoạch công việc sẵn sàng.` : result.autoPlanning.message ?? 'Đã lưu gói. Mở Bảo trì để kiểm tra ngày bàn giao, chi nhánh và hoàn tất theo nhóm.'} <Link to="/app/maintenance?tab=planning">Xem lịch bảo trì</Link></p>}
            <div className="bulk-import__counts" role="status">
              <span>{`${newDevices.length} thiết bị mới`}</span>
              <span>{`${duplicates.length} dòng thiết bị trùng`}</span>
              {result.createdOrganization && <span>{`${organization.customers.length} khách hàng mới`}</span>}
              {[...organizationGroups.slice(1), ...catalogGroups, warrantyGroup].filter(group => group.rows.length).map(group =>
                <span key={group.label}>{`${group.rows.length} ${group.countLabel}`}</span>)}
              {issues.length > 0 && <span data-tone="invalid">{issues.length} dòng cần sửa</span>}
            </div>
          </div>
          {([
            ["Thiết bị đăng ký mới", newDevices],
            ["Thiết bị trùng", duplicates],
          ] as const).filter(([, rows]) => rows.length > 0).map(([label, rows]) => <details className="bulk-import__report-group" key={label}>
            <summary>{label} ({rows.length})</summary>
            <ul className="bulk-import__catalog">
              {rows.map(row => {
                const registration = row.registrationId ? registrationsById.get(row.registrationId) : undefined;
                const assetCode = registration?.equipmentSummary?.assetCode ?? row.assetCode;
                const serial = registration?.equipmentSummary?.serialNumber ?? row.serialNumber;
                return <li key={row.row}>
                  {registration ? <Link to={`/app/equipment/${registration.equipmentId}`}>{assetCode || `Dòng ${row.row}`}</Link> : <strong>{assetCode || `Dòng ${row.row}`}</strong>}
                  <span>Dòng {row.row}{serial ? ` · Số sê-ri ${serial}` : ""}{row.classification === "EXISTING" ? " · Đã có trong hệ thống" : row.classification === "DUPLICATE" ? " · Lặp trong tệp" : ""}</span>
                  {row.classification === "DUPLICATE" && row.message && <small>{row.message}</small>}
                </li>;
              })}
            </ul>
          </details>)}
          <ImportCreatedGroups groups={[...organizationGroups, ...catalogGroups, warrantyGroup]} />
          {issues.length > 0 && <details className="bulk-import__notice" open>
            <summary>Dòng cần sửa ({issues.length})</summary>
            <ul className="bulk-import__catalog">
              {issues.map(row => <li key={row.row}>{row.classification} · {row.sheet} · dòng {row.row} · cột {row.column}: {row.message} {row.suggestion}</li>)}
            </ul>
          </details>}
          <div className="bulk-import__confirm">
            <button
              type="button"
              className="ws-button ws-button--secondary"
              onClick={() => {
                setResult(null);
                setLocked(false);
                setPreview(null);
                setCommand(null);
                setPreparedWorkbookRows(null);
                setBusinessWorkbook(null);
                setImportFileName("");
                createdOrganization.current = emptyOrganizationChanges();
                setOrganizationBeforeSubmit(emptyOrganizationChanges());
              }}
            >
              Nhập lô tiếp theo
            </button>
            {close && <button type="button" className="ws-button" onClick={close}>Về danh sách thiết bị</button>}
          </div>
        </section>
      )}
    </div>
  );
  return close
    ? <AdminDialog title="Nhập lô thiết bị" close={close} busy={busy} className="bulk-import-dialog">{body}</AdminDialog>
    : body;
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
