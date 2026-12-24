import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { bases } from "../api/config";
import { getSessionGeneration, useSession } from "../auth/session";
import { DirectoryPagination, SetupPage } from "./registration-shared";
import { useDirectory, errorText } from "./registration-data";
import { StatusBadge } from "../components/Badges";
import { AdminDialog } from "./administration-ui";
import type { Page } from "../types/domain";
import { workbookSourceRow, downloadBlob, makeXlsxWorkbook, parseXlsxWorkbook, type SheetRow } from '../features/equipment/spreadsheet';
import { equipmentColumns, serviceHandoverWorkbook } from "../features/equipment/handover-file";
import { handoverDemoWorkbook } from "../features/equipment/catalogue-demo";
import { conflictingWorkbookDocuments, importErrorFiles, importErrorSource, type ImportErrorSource } from '../features/equipment/import-error-files';
import "./minh-asset-ux.css";
import "../features/equipment/excel-import.css";

type BulkResult = {
  autoPlanning?: { status: string; planned?: number; message?: string };
  id: string;
  status: string;
  rows?: Preview["rows"];
  createdOrganization?: OrganizationChanges;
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

type CatalogIssue = { entered: string; reason: string; count: number };
type CatalogPreviewRow =
  | { row: number; valid: false; column: string; message: string; classification: string }
  | { row: number; valid: true; modelId?: string; manufacturerCode: string; categoryCode: string; modelCode: string; createManufacturer: boolean; createCategory: boolean; createModel: boolean; linkModel: boolean };
type Preview = {
  valid: boolean;
  count: number;
  rows: ImportRow[];
  catalogIssues?: CatalogIssue[];
};
type BulkCommand = {
  key: string;
  body: { rows: { sourceRow: number; assetCode: string; serialNumber: string }[] };
  errors?: ImportRow[];
  errorSource?: ImportErrorSource;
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
      <div className="bulk-import__table" role="region" aria-label={group.label} tabIndex={0}>
        <table><thead><tr><th scope="col">Mã</th><th scope="col">Tên</th><th scope="col">Thông tin liên quan</th></tr></thead>
          <tbody>{group.rows.map(row => <tr key={row.id}><td>{row.code}</td><td><Link to={row.path}>{row.name}</Link></td><td>{row.context || '—'}</td></tr>)}</tbody>
        </table>
      </div>
    </details>
  ));
}
type BusinessWorkbook = Record<string, SheetRow[]>;
type OrgLookups = {
  customers: { id: string; code: string; name: string; address?: string | null; status: string }[];
  sites: { defaultServicingBranchId?: string | null; id: string; customerId: string; customerCode: string; code: string; name?: string; address?: string; status: string }[];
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
  maintenance: Record<string, unknown>;
  serviceCommitment: Record<string, unknown>;
  errors: string[];
  classification?: string;
};
function downloadHandoverWorkbook(withSample = false) {
  const bytes = makeXlsxWorkbook(withSample ? handoverDemoWorkbook() : serviceHandoverWorkbook());
  downloadBlob(new Blob([bytes.buffer as ArrayBuffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), withSample ? "SERVIO-02-Thiet-bi-khach-hang-va-goi-demo.xlsx" : "mau-nhap-ban-giao.xlsx");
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
const catalogPreview = (rows: { sourceRow: number; modelCatalog: Record<string, string> }[]) =>
  api.asset<{ rows: CatalogPreviewRow[]; capabilities?: { recordWarranty: boolean; recordMaintenance: boolean } }>(
    "/bulk-handovers/catalog-preview", { method: "POST", body: { rows } },
  );
async function lookupWorkbookOrganizations(workbook: BusinessWorkbook): Promise<OrgLookups> {

  const equipmentRows = workbook["Thiết bị bàn giao"] ?? [];
  const unique = (values: string[]) => [...new Set(values.filter(Boolean))];
  const body = {
    customerCodes: unique(equipmentRows.map(row => textField(row, "customerCode"))),
    sites: unique(equipmentRows.map(row => keyOf(textField(row, "customerCode"), textField(row, "siteCode"))))
      .map(key => { const [customerCode, code] = key.split("\u0000"); return { customerCode, code }; }),
    locations: unique(equipmentRows.flatMap(row => (workbookLocations(row) ?? []).map(location => workbookLocationKey(row, location.code))))
      .map(key => { const [customerCode, code, locationCode] = key.split("\u0000"); return { customerCode, code, locationCode }; }),
  };
  return api.organization<OrgLookups>("/lookups/batch", { method: "POST", body: Object.fromEntries(Object.entries(body).filter(([, values]) => values.length)) });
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
  const formId = useId();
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
  const [exporting, setExporting] = useState(false);
  async function exportSites() {
    if (exporting) return;
    setExporting(true);
    setError('');
    try {
      const sheets = serviceHandoverWorkbook();
      const directory = sheets[0];
      let offset = 0;
      for (let page = 1; ; page++) {
        const customers = await api.organization<Page<{ id: string; name: string; code: string }>>(
          '/customers?status=ACTIVE&pageSize=100&page=' + page,
        );
        if (generation !== getSessionGeneration()) return;
        for (let start = 0; start < customers.items.length; start += 5) {
          const records = await Promise.all(customers.items.slice(start, start + 5).map(async customer => {
            const sites = await api.organization<{ name: string; code: string; address: string; status: string }[]>(
              '/customers/' + customer.id + '/sites',
            );
            return sites.filter(site => site.status === 'ACTIVE').map(site => ({
              customerCode: customer.code, customerName: customer.name,
              siteCode: site.code, siteName: site.name, siteAddress: site.address,
            }));
          }));
          if (generation !== getSessionGeneration()) return;
          for (const group of records) directory.rows.push(...group);
        }
        offset += customers.items.length;
        if (!customers.items.length || offset >= customers.total) break;
      }
      const bytes = makeXlsxWorkbook(sheets);
      downloadBlob(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'SERVIO-02-tra-cuu-co-so.xlsx');
    } catch (cause) {
      if (generation === getSessionGeneration()) setError(errorText(cause));
    } finally { setExporting(false); }
  }
  const [unrouted, setUnrouted] = useState<string[]>([]);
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

    const sourceRows = workbook["Thiết bị bàn giao"] ?? [];
    type CatalogueResolution = { row: number; valid: boolean; message?: string; column?: string; issues?: { column: string; message: string }[]; serviceCommitment?: Record<string, unknown> & { warranty: { status: string; snapshot?: Record<string, string> }; maintenance: { status: string; snapshot?: Record<string, string> } } };
    let catalogueRows: CatalogueResolution[] = [];
    if (sourceRows.length) {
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
    const equipmentRows = sourceRows;
    if (!equipmentRows.length || equipmentRows.length > 2000) throw new Error("Sheet Thiết bị bàn giao cần có từ 1 đến 2.000 dòng.");
    const [customerLookup, catalog] = await Promise.all([
      lookupWorkbookOrganizations(workbook),
      catalogPreview(equipmentRows.map((row, index) => ({ sourceRow: workbookSourceRow(row, index), modelCatalog: workbookModel(row) }))),
    ]);
    const catalogByLine = new Map(catalog.rows.map(row => [row.row, row]));
    const catalogIssues = new Map<string, CatalogIssue>();
    const customerByCode = new Map(customerLookup.customers.map(row => [keyOf(row.code), row]));
    const siteByCode = new Map(customerLookup.sites.map(row => [keyOf(row.customerCode, row.code), row]));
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
      const identity = keyOf(...['batchCode', 'customerCode', 'siteCode', 'locationCode', 'manufacturerCode', 'categoryCode', 'modelCode', 'assetCode', 'serialNumber', 'warrantySource', 'maintenanceStatus'].map(field => textField(row, field)),
        textField(row, 'maintenancePackageCode'), textField(row, 'maintenancePackageRevision'));
      for (const key of [keyOf('asset', textField(row, 'assetCode')).toLowerCase(), keyOf('serial', ...['manufacturerCode', 'categoryCode', 'modelCode', 'serialNumber'].map(field => textField(row, field))).toLowerCase()]) {
        const group = identityGroups.get(key) ?? new Set<string>(); group.add(identity); identityGroups.set(key, group);
      }
    }
    const seenAsset = new Set<string>(), seenSerial = new Set<string>();
    const documentConflicts = conflictingWorkbookDocuments(equipmentRows);
    const prepared: PreparedWorkbookRow[] = [];
    for (const [index, row] of equipmentRows.entries()) {
      const errors: string[] = [];
      if (documentConflicts.has(workbookSourceRow(row, index))) errors.push('batchCode,documentNo,documentDate: CONFLICT; cùng chứng từ trong một lô của khách hàng có nhiều ngày khác nhau. Đối chiếu các dòng liên quan.');
      const customerCode = textField(row, "customerCode"), siteCode = textField(row, "siteCode");
      const manufacturerCode = textField(row, "manufacturerCode"), categoryCode = textField(row, "categoryCode"), modelCode = textField(row, "modelCode");
      const assetCode = textField(row, "assetCode"), serialNumber = textField(row, "serialNumber");
      const deliveryMethod = textField(row, "deliveryMethod").toUpperCase();
      const sellerState = textField(row, "sellerHandoverStatus").toUpperCase();
      const warrantySource = textField(row, 'warrantySource').toUpperCase();
      if (warrantySource !== 'CATALOGUE') errors.push('warrantySource: dùng CATALOGUE để lấy bảo hành từ danh mục model đã nhập.');
      const catalogueResolution = resolvedByLine.get(workbookSourceRow(row, index));
      if (catalogueResolution && !catalogueResolution.valid) {
        for (const issue of catalogueResolution.issues?.length ? catalogueResolution.issues : [{ column: catalogueResolution.column ?? 'modelCode', message: catalogueResolution.message ?? 'Không đối chiếu được danh mục.' }])
          errors.push(`Thiết bị bàn giao · dòng ${workbookSourceRow(row, index)} · cột ${issue.column.split(',').map(column => column === 'handoverDate' ? 'actualHandoverDate' : column).join(',')}: ${issue.message}`);
      }
      for (const field of ['batchCode', 'customerCode', 'siteCode', 'manufacturerCode', 'categoryCode', 'modelCode', 'assetCode', 'serialNumber']) {
        if (!textField(row, field)) errors.push(`${field}: bổ sung mã bắt buộc.`);
      }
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
      const customer = customerByCode.get(keyOf(customerCode));
      const site = siteByCode.get(keyOf(customerCode, siteCode));
      if (!customer) errors.push('customerCode: Chưa có khách hàng. Hãy tạo hồ sơ tại trang Khách hàng.');
      else if (customer.status !== 'ACTIVE') errors.push('customerCode: Khách hàng đã ngừng hoạt động.');
      else if (!site || site.customerId !== customer.id) errors.push('siteCode: Không tìm thấy cơ sở thuộc khách hàng này. Yêu cầu quản trị khách hàng tạo cơ sở trước.');
      else if (site.status !== 'ACTIVE') errors.push('siteCode: Cơ sở đã ngừng hoạt động.');
      const locationCode = textField(row, "locationCode");
      const locationName = textField(row, "locationName");
      const location = locationCode ? locationByCode.get(keyOf(customerCode, siteCode, locationCode)) : undefined;
      const path = workbookLocations(row);
      if (!path) errors.push("locationPath: dùng LOẠI|MÃ|TÊN theo từng cấp, ngăn cách bằng >; vị trí cuối phải khớp locationCode và locationName.");
      for (const node of path ?? []) {
        const key = workbookLocationKey(row, node.code);
        const existing = locationByCode.get(key);
        const parent = node.parentCode ? locationByCode.get(workbookLocationKey(row, node.parentCode)) : null;
        if (!existing || existing.status !== 'ACTIVE') errors.push('locationCode: Vị trí chưa tồn tại hoặc đã ngừng hoạt động. Liên hệ quản lý cơ sở.');
        if ((locationDeclarations.get(key)?.size ?? 0) > 1 || (existing && node.explicit && (
          existing.name !== node.name || existing.type !== node.type || (existing.parentId ?? null) !== (parent?.id ?? null) || (node.parentCode && !parent)
        ))) errors.push(`locationPath: CONFLICT; kiểm tra tên, loại và vị trí cha của mã ${node.code} trong cơ sở.`);
      }
      if (!locationCode && locationName) errors.push("locationCode: bổ sung mã khi đã khai báo tên vị trí.");
      if (location?.name && locationName && location.name !== locationName) errors.push("locationName: CONFLICT; mã vị trí đã có tên khác.");
      if (!catalogueResolution) throw new Error(`Thiếu kết quả đối chiếu model ở dòng ${line}. Kiểm tra lại danh sách.`);
      const resolved = catalogueResolution.serviceCommitment;
      const commitment = {
        ...resolved,
        source: 'SELLER_WORKBOOK',
        batchCode: textField(row, 'batchCode').normalize('NFC').toUpperCase(),
        ...Object.fromEntries(['documentNo', 'documentDate', 'deliveryEvidence'].flatMap(key => textField(row, key) ? [[key, textField(row, key)]] : [])),
        sellerHandoverStatus: sellerState,
      };
      const maintenance = resolved?.maintenance.status === 'NO'
        ? { mode: 'NONE', reason: 'Bên bán xác nhận không chọn gói bảo trì.' }
        : { mode: 'UNCONFIRMED' };
      if (catalog.capabilities?.recordWarranty === false && resolved && (resolved.warranty.status === 'NO' || (resolved.warranty.status === 'YES' && sellerState !== 'PENDING')))
        errors.push('warrantySource: tài khoản thiếu quyền ghi nhận bảo hành.');
      if (catalog.capabilities?.recordMaintenance === false && maintenance.mode !== 'UNCONFIRMED')
        errors.push('maintenanceStatus: cần tài khoản Quản lý dịch vụ để ghi nhận quyết định bảo trì.');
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
        warranty: { mode: 'UNCONFIRMED' },
        maintenance,
        serviceCommitment: commitment,
        errors,
        classification: errors.some(error => error.includes("CONFLICT")) ? "CONFLICT" : errors.some(error => error.includes("Trùng")) ? "DUPLICATE" : errors.length ? "MISSING_INFORMATION" : "NEW",
      });
    }
    const validSites = new Set(prepared.filter(row => !row.errors.length).map(row => row.siteId));
    setUnrouted(customerLookup.sites.filter(site => validSites.has(site.id) && !site.defaultServicingBranchId).map(site => site.code));
    setPreparedWorkbookRows(prepared);
    const rows = prepared.map(row => {
      const issues = row.errors.map(message => {
        const declaration = message.match(/^(.*?) · dòng (\d+) · cột ([^:]+):/);
        const columns = [...new Set([...equipmentColumns, "locationPath", "sellerHandoverStatus", "customerAdminName", "customerAdminEmail"])].filter(column => message.includes(column));
        return {
          sheet: declaration?.[1] ?? 'Thiết bị bàn giao',
          row: declaration ? Number(declaration[2]) : row.row,
          column: declaration?.[3] ?? (columns.length ? columns.join(',')
            : /WARRANTY|bảo hành/i.test(message) ? 'warrantyStatus'
            : /MAINTENANCE|bảo trì/i.test(message) ? 'maintenancePackageCode'
            : /Trùng mã tài sản/i.test(message) ? 'assetCode,serialNumber'
            : /khách và cơ sở/i.test(message) ? 'customerCode,siteCode'
            : /khách/i.test(message) ? 'customerCode'
            : /cơ sở/i.test(message) ? 'siteCode' : 'input'),
          message: declaration ? message.slice(declaration[0].length).trim() : message,
          suggestion: 'Sửa cột theo thông báo rồi tải lại tệp.',
        };
      });
      return { row: row.row, valid: !issues.length, classification: row.classification, sheet: 'Thiết bị bàn giao', issues,
        column: issues.map(issue => issue.column).join('; '), message: row.errors.join(' ') || undefined,
        suggestion: issues[0]?.suggestion };
    });
    setPreview({ valid: rows.every(row => row.valid), count: rows.length, rows, catalogIssues: [...catalogIssues.values()] });
  }

  async function workbookRequestBody(prepared: PreparedWorkbookRow[]) {
    const resolved = prepared.filter(item => !item.errors.length);
    pendingErrors.current = preview?.rows.filter(row => !row.valid) ?? [];
    const rows = resolved.map(item => {
      const source = item.source;
      if (!item.customerId || !item.siteId) throw new Error('Thiếu mã khách hàng hoặc cơ sở.');
      return {
        sheet: "Thiết bị bàn giao",
        sourceRow: item.row,
        modelCatalog: workbookModel(source),
        customerId: item.customerId,
        customerSiteId: item.siteId,
        ...(item.locationId ? { locationId: item.locationId } : {}),
        assetCode: textField(source, "assetCode"),
        serialNumber: textField(source, "serialNumber"),
        deliveryMethod: textField(source, "deliveryMethod").toUpperCase(),
        ...(textField(source, "purchaseDate") ? { purchaseDate: textField(source, "purchaseDate") } : {}),
        ...(textField(source, "actualHandoverDate") ? { handoverDate: textField(source, "actualHandoverDate") } : {}),
        ...(textField(source, "installationDate") ? { installationDate: textField(source, "installationDate") } : {}),
        ...(textField(source, "commissionedDate") ? { commissionedDate: textField(source, "commissionedDate") } : {}),
        ...(textField(source, "displayName") ? { displayName: textField(source, "displayName") } : {}),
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
    if (resolvedByBackend.errors.length) setPreview(current => current ? { ...current, valid: false, rows: current.rows.map(row => resolvedByBackend.errors.find(error => error.row === row.row) ?? row) } : current);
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
      if (!name.endsWith('.xlsx')) throw new Error('Chỉ nhận file Excel .xlsx. Tải mẫu file 02 trong cửa sổ này.');
      const workbook = await parseXlsxWorkbook(file);
      if (!workbook['Thiết bị bàn giao']) throw new Error('File 02 cần sheet Thiết bị bàn giao.');
      if (workbook['Model và bảo hành'] || workbook['Điều khoản dịch vụ'])
        throw new Error('File thuộc mẫu nhập cũ hoặc file 01. Tải mẫu file 02: bảo hành và gói được đối chiếu từ hệ thống.');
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
        const body = await workbookRequestBody(preparedWorkbookRows);

        const verified = await api.asset<Preview>("/bulk-handovers/preview", { method: "POST", body });
        const columnNames: Record<string, string> = { modelId: 'manufacturerCode,categoryCode,modelCode', customerId: 'customerCode', customerSiteId: 'siteCode', locationId: 'locationCode', handoverDate: 'actualHandoverDate', warranty: 'warrantySource', maintenance: 'maintenancePackageCode,maintenancePackageRevision' };
        verified.rows = verified.rows.map(row => ({ ...row, column: row.column?.split(',').map(column => columnNames[column] ?? column).join(',') }));
        pendingErrors.current = [...pendingErrors.current, ...verified.rows.filter(row => !row.valid)];
        setPreview(current => current ? { ...current, valid: verified.valid && current.valid, rows: current.rows.map(row => verified.rows.find(item => item.row === row.row) ?? row) } : verified);
        if (!verified.rows.some(row => row.valid)) throw new Error('Không còn dòng hợp lệ sau đối chiếu backend.');
        body.rows = body.rows.filter(row => verified.rows.some(outcome => outcome.row === row.sourceRow && outcome.valid));
        const errors = pendingErrors.current.map(row => {
          const source = preparedByLine.get(row.row);
          return { ...row, assetCode: source && textField(source, "assetCode"), serialNumber: source && textField(source, "serialNumber") };
        });
        activeCommand = { key: crypto.randomUUID(), body, errors, errorSource: importErrorSource(businessWorkbook), createdOrganization: createdOrganization.current };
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
  const relocated = resultRows.filter(row => row.valid && row.classification === "UPDATED");
  const duplicates = resultRows.filter(row => row.classification === "DUPLICATE" || (row.valid && row.classification === "EXISTING"));
  const issues = resultRows.filter(row => !row.valid && row.classification !== "DUPLICATE");
  const errorSource = businessWorkbook ? importErrorSource(businessWorkbook) : command?.errorSource;
  const errorFiles = errorSource ? importErrorFiles(errorSource, result ? resultRows : previewRows) : [];
  const errorDownloads = errorFiles.length > 0 && <section className="bulk-import__error-files" aria-label="File Excel thiết bị lỗi">
    <h3>Tải danh sách thiết bị cần sửa</h3>
    <p>Mỗi file chứa các thiết bị có cùng tổ hợp lỗi, giữ dữ liệu gốc và kèm sheet Chi tiết lỗi. Sửa rồi nhập lại file tương ứng.</p>
    <div className="bulk-import__table"><table>
      <thead><tr><th scope="col">Nhóm lỗi</th><th scope="col">Số thiết bị</th><th scope="col">File trả lại</th></tr></thead>
      <tbody>{errorFiles.map(file => <tr key={file.key}>
        <td>{file.label}</td><td>{file.count}</td><td><button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={() => {
          const bytes = makeXlsxWorkbook(file.sheets);
          downloadBlob(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), file.name);
        }}>{`Tải Excel · ${file.label}`}</button></td>
      </tr>)}</tbody>
    </table></div>
  </section>;
  const registrationsById = new Map(result?.registrations.map(row => [row.id, row]));
  const organization = result?.createdOrganization ?? command?.createdOrganization ?? organizationBeforeSubmit;
  const organizationGroups = [
    { label: "Khách hàng đã tạo", countLabel: "khách hàng mới", rows: organization.customers.map(row => ({ ...row, path: `/app/customers/${row.id}` })) },
    { label: "Cơ sở đã tạo", countLabel: "cơ sở mới", rows: organization.sites.map(row => ({ ...row, path: `/app/customers/${row.customerId}#section=sites` })) },
    { label: "Vị trí đã tạo", countLabel: "vị trí mới", rows: organization.locations.map(row => ({ ...row, path: `/app/customers/${row.customerId}#section=sites` })) },
    { label: "Liên hệ đã tạo", countLabel: "liên hệ mới", rows: organization.contacts.map(row => ({ ...row, path: `/app/customers/${row.customerId}` })) },
  ].filter(group => group.rows.length);
  const warrantyGroup = { label: "Bảo hành đã tạo", countLabel: "bảo hành mới", rows: (result?.createdWarranties ?? []).map(row => ({
    id: row.id, code: row.serialNumber, name: row.assetCode, path: `/app/equipment/${row.equipmentId}`, context: `${row.startDate} – ${row.endDate}`,
  })) };
  function deviceTable(rows: ImportRow[], label: string) {
    return <div className="bulk-import__table" role="region" aria-label={label} tabIndex={0}>
      <table className="bulk-import__devices"><thead><tr><th scope="col">Dòng</th><th scope="col">Thiết bị / model / sê-ri</th><th scope="col">Lô / khách hàng / cơ sở</th><th scope="col">Kết quả</th><th scope="col">Thông tin cần sửa</th></tr></thead>
        <tbody>{rows.map(row => {
          const registration = row.registrationId ? registrationsById.get(row.registrationId) : undefined;
          const source = preparedByLine.get(row.row) ?? errorSource?.workbook['Thiết bị bàn giao']?.[errorSource.rowNumbers.indexOf(row.row)];
          const assetCode = registration?.equipmentSummary?.assetCode ?? row.assetCode ?? source?.assetCode;
          const serial = registration?.equipmentSummary?.serialNumber ?? row.serialNumber ?? source?.serialNumber;
          const status = row.valid ? (result ? row.classification === 'UPDATED' ? 'Đã cập nhật vị trí' : row.classification === 'EXISTING' ? 'Đã có trong hệ thống' : 'Đã thêm' : row.classification === 'UPDATED' ? 'Sẽ cập nhật vị trí' : 'Hợp lệ') : row.classification === 'DUPLICATE' ? 'Lặp trong tệp' : 'Cần sửa';
          return <tr key={row.row}><td>{row.row}</td><td>{registration ? <Link to={`/app/equipment/${registration.equipmentId}`}>{assetCode || `Dòng ${row.row}`}</Link> : <strong>{assetCode || `Dòng ${row.row}`}</strong>}<small>{source?.modelCode}</small><small>{serial}</small></td>
            <td>{source?.batchCode || '—'}<small>{source?.customerCode} · {source?.siteCode}</small><small>{source?.maintenancePackageCode || 'Không chọn gói bảo trì'}</small></td>
            <td><StatusBadge status={row.valid ? 'ACTIVE' : row.classification === 'DUPLICATE' ? 'EXISTING' : 'AWAITING_INFO'} label={status} /></td>
            <td>{row.valid ? '—' : <ul className="bulk-import__issues">{(row.issues?.length ? row.issues : [{ sheet: row.sheet ?? 'Thiết bị bàn giao', row: row.row, column: row.column ?? '', message: row.message ?? 'Đối chiếu thông tin thiết bị.' }]).map((issue, index) => <li key={index}>{issue.message}<small>{issue.sheet} · dòng {issue.row} · cột {issue.column}</small></li>)}</ul>}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>;
  }
  const body = (
    <div className="bulk-import excel-import-body">
      {!result && resolvingBatch && (
        <p role="status" className="bulk-import__muted">
          {operation === "submit" ? "Đang nhập lô thiết bị…" : "Đang kiểm tra kết quả lô…"}
        </p>
      )}
      {!result && !resolvingBatch && !command && (
        <form id={formId} onSubmit={(event) => void check(event)} className="bulk-import__form">
          <fieldset disabled={busy || locked}>
            <p className="excel-import-intro">Dùng mã khách hàng và mã cơ sở đã có. Chỉ nhập mã vị trí nếu cơ sở đã khai báo vị trí đó.</p>
            {preview && unrouted.length > 0 && <p role="status">Chờ phân bổ chi nhánh phục vụ: {unrouted.join(', ')}. Có thể nhập thiết bị trước khi phân bổ.</p>}
            <label className="excel-import-file">
              <input
                type="file"
                aria-label="Chọn file Excel thiết bị"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) return readFile(file);
                }}
              />
              <span className="ws-button ws-button--secondary" aria-hidden="true">{importFileName ? "Đổi tệp" : "Chọn tệp"}</span>
              <span className="excel-import-file-info">
                <strong>{importFileName || "File Excel thiết bị (.xlsx)"}</strong>
                <small>{importFileName
                  ? `${businessWorkbook?.["Thiết bị bàn giao"]?.length ?? 0} dòng thiết bị`
                  : "Tối đa 5 MB và 2.000 dòng"}</small>
              </span>
            </label>
            <div className="excel-import-downloads">
              <button type="button" className="ws-button ws-button--secondary" disabled={exporting} onClick={() => void exportSites()}>{exporting ? 'Đang tải danh sách…' : 'Tải mẫu kèm mã khách hàng và cơ sở'}</button>
              <button type="button" className="ws-button ws-button--secondary" onClick={() => downloadHandoverWorkbook()}>Tải mẫu Excel trống</button>
              <button type="button" className="ws-button ws-button--secondary" onClick={() => downloadHandoverWorkbook(true)}>Tải Excel demo · 6 thiết bị</button>
            </div>
          </fieldset>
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
          <h3>Kết quả đối chiếu</h3>
          <p role="status">{`${validCount} hợp lệ · ${invalidCount} cần sửa`}</p>
          <div className="bulk-import__table"><table className="bulk-import__summary"><caption>Thống kê đối chiếu</caption>
            <thead><tr><th scope="col">Kết quả</th><th scope="col">Số dòng</th></tr></thead>
            <tbody><tr><th scope="row">Hợp lệ</th><td>{validCount}</td></tr><tr><th scope="row">Cần sửa</th><td>{invalidCount}</td></tr></tbody>
          </table></div>
          {preview.catalogIssues && preview.catalogIssues.length > 0 && <p className="bulk-import__muted">Đối chiếu mã hãng, loại và model với <Link to="/app/service-catalogue?view=models">danh mục đã nhập</Link>.</p>}
          {validCount === 0 && <p>Chưa thể nhập thiết bị. Sửa các dòng lỗi rồi chọn lại file.</p>}
          {errorDownloads}
          {validCount > 0 && invalidCount > 0 && <label className="bulk-import__filter"><input type="checkbox" checked={errorsOnly} onChange={event => { setErrorsOnly(event.target.checked); setPreviewPage(1); }} />Chỉ hiện dòng cần sửa</label>}
          {deviceTable(currentRows, 'Chi tiết đối chiếu thiết bị')}
          {filteredRows.length > 20 && <DirectoryPagination page={page} total={filteredRows.length} label="dòng" onChange={setPreviewPage} />}
        </section>
      )}
      {locked && !result && !busy && command && <section className="bulk-import__notice">
        <h3>Kiểm tra lô đang chờ kết quả</h3><p>Kiểm tra kết quả hoặc gửi lại cùng mã để tránh tạo trùng.</p><p>Mã lô: <code>{command.key}</code></p>
        <div className="excel-import-downloads"><button type="button" className="ws-button ws-button--secondary" onClick={() => void recover()}>Kiểm tra lô đã tạo</button><button type="button" className="ws-button" onClick={() => void submit()}>Gửi lại đúng lô đã lưu</button></div>
      </section>}
      {locked && !command && saved.error && <button type="button" className="ws-button ws-button--secondary" onClick={() => { sessionStorage.removeItem(storageKey); setLocked(false); setError(''); }}>Tôi đã đối chiếu hồ sơ, bắt đầu lô mới</button>}
      {result && <section className="bulk-import__results" aria-label="Kết quả nhập lô">
        <h3>Kết quả nhập lô</h3><p role="status">{`Đã xử lý ${resultRows.length} dòng${importFileName ? ` từ ${importFileName}` : ''}.`}</p>
        {result.autoPlanning && <p>{result.autoPlanning.status === 'READY' ? `Đã đối chiếu gói: ${result.autoPlanning.planned ?? 0} kế hoạch công việc sẵn sàng.` : result.autoPlanning.message ?? 'Đã lưu gói. Kiểm tra chi nhánh và hoàn tất lịch theo nhóm.'} <Link to="/app/maintenance?tab=planning">Xem lịch bảo trì</Link></p>}
        <div className="bulk-import__table" role="region" aria-label="Thống kê nhập lô" tabIndex={0}>
          <table className="bulk-import__summary"><caption>Thống kê kết quả</caption><thead><tr><th scope="col">Nhóm thông tin</th><th scope="col">Số lượng</th></tr></thead>
            <tbody>{[
              { label: 'Thiết bị mới', count: newDevices.length }, { label: 'Thiết bị cập nhật vị trí', count: relocated.length }, { label: 'Dòng thiết bị trùng', count: duplicates.length }, { label: 'Dòng cần sửa', count: issues.length },
              ...organizationGroups.map(group => ({ label: group.label, count: group.rows.length })), { label: warrantyGroup.label, count: warrantyGroup.rows.length },
            ].map(item => <tr key={item.label}><th scope="row">{item.label}</th><td>{item.count}</td></tr>)}</tbody>
          </table>
        </div>
        {([['Thiết bị đăng ký mới', newDevices], ['Thiết bị cập nhật vị trí', relocated], ['Thiết bị trùng', duplicates], ['Dòng cần sửa', issues]] as const).filter(([, rows]) => rows.length > 0).map(([label, rows]) => <details key={label} className="bulk-import__report-group" open={label === 'Dòng cần sửa'}>
          <summary>{`${label} (${rows.length})`}</summary>{deviceTable(rows, label)}
        </details>)}
        <ImportCreatedGroups groups={[...organizationGroups, warrantyGroup]} />
        {errorDownloads}

      </section>}

    </div>
  );
  const footer = <footer className="excel-import-footer">
    {close && <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={close}>{result ? 'Đóng' : 'Hủy'}</button>}
    {result ? <button type="button" className="ws-button" onClick={() => {
      setResult(null); setLocked(false); setPreview(null); setCommand(null); setPreparedWorkbookRows(null); setBusinessWorkbook(null); setImportFileName('');
      createdOrganization.current = emptyOrganizationChanges(); setOrganizationBeforeSubmit(emptyOrganizationChanges());
    }}>Nhập lô tiếp theo</button> : !command && (preview && validCount > 0
      ? <button type="button" className="ws-button" disabled={busy || locked} onClick={() => void submit()}>{operation === 'submit' ? 'Đang nhập…' : `Xác nhận ${validCount} dòng hợp lệ`}</button>
      : <button form={formId} type="submit" className="ws-button" disabled={busy || locked || !businessWorkbook}>{operation === 'check' ? 'Đang kiểm tra…' : 'Kiểm tra danh sách'}</button>)}
  </footer>;
  return close
    ? <AdminDialog title="Nhập lô thiết bị" close={close} busy={busy} className="excel-import-dialog">{body}{footer}</AdminDialog>
    : <>{body}{footer}</>;
}

type PublicEquipment = {
  name: string;
  model: string;
  warrantyStatus: string;
  formToken: string | null;
  formExpiresAt: string | null;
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
        : body
          ? response.status === 404
            ? "Biểu mẫu đã hết hiệu lực hoặc mã không còn nhận báo sự cố công khai. Mở lại trang để kiểm tra."
            : "Chưa gửi được thông tin. Vui lòng kiểm tra nội dung và thử lại."
          : "Chưa tải được thông tin tra cứu công khai. Vui lòng thử lại.",
    );
  return response.json();
}
export function PublicQrLandingPage() {
  const { token = "" } = useParams();
  return <PublicQrLanding key={token} token={token} />;
}
function PublicQrLanding({ token }: { token: string }) {
  const { profile } = useSession();
  const securePath = `/portal/qr/${encodeURIComponent(token)}/secure`;
  const [data, setData] = useState<PublicEquipment | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [publicUnavailable, setPublicUnavailable] = useState(false);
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
        if (!active) return;
        if (cause instanceof ApiError && cause.status === 404) {
          setPublicUnavailable(true);
        } else {
          setError(cause instanceof ApiError ? cause.message : 'Chưa tải được thông tin thiết bị. Kiểm tra kết nối và thử lại.');
        }
      },
    );
    return () => {
      active = false;
    };
  }, [token]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data?.formToken || inFlight.current) return;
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
  if (profile?.roles?.includes('CUSTOMER_USER')) return <Navigate to={securePath} replace />;
  if (publicUnavailable && profile) return <Navigate to={securePath} replace />;

  return (
    <main className="minh-public-page">
      <header>
        <span className="minh-eyebrow">DỊCH VỤ THIẾT BỊ</span>
        <h1>Thông tin và hỗ trợ thiết bị</h1>
        <p>Tra cứu bằng mã được dán trên máy.</p>
        {!publicUnavailable && !profile && <Link to={securePath}>Đăng nhập để báo lỗi cho quản lý cơ sở</Link>}
      </header>
      {error && (
        <p role="alert" className="m1-error">
          {error}
        </p>
      )}
      {!data && !error && !publicUnavailable && <p role="status">Đang kiểm tra mã…</p>}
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
        data?.formToken && (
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
      {data && !data.formToken && (
        <p>Thiết bị hiện chỉ hỗ trợ tra cứu công khai. Đăng nhập để gửi yêu cầu hỗ trợ theo quyền.</p>
      )}
      {publicUnavailable ? (
        <section className="m1-card minh-ux-card">
          <h2>Tra cứu bằng tài khoản Servio</h2>
          <p role="status">
            Tra cứu công khai không khả dụng cho mã này. Đăng nhập để kiểm tra mã và mở hồ sơ thiết bị theo quyền.
          </p>
          <Link className="minh-qr-open" to={securePath}>Đăng nhập để xem hồ sơ và báo lỗi cho quản lý cơ sở</Link>
        </section>
      ) : (
        profile && <Link to={securePath}>Mở hồ sơ thiết bị</Link>
      )}
    </main>
  );
}

type QrSettings = {
  enabled: boolean;
  hasQr: boolean;
  eligible: boolean;
  routingReady: boolean;
  acceptingInquiries: boolean;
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
            QR được cấp mới mặc định cho phép người quét xem model và tình trạng
            bảo hành. Khách hàng, địa điểm, số sê-ri và lịch sử nằm trong hồ sơ
            yêu cầu đăng nhập.
          </p>
          {!state.value.hasQr && (
            <p>
              Thiết bị chưa có mã QR hiệu lực. Vào hồ sơ thiết bị để tạo mã
              trước.
            </p>
          )}
          {state.value.enabled && (
            <p>{state.value.acceptingInquiries
              ? "Mã đang nhận báo sự cố công khai."
              : state.value.routingReady
                ? "Cập nhật chi nhánh tiếp nhận để nhận báo sự cố qua mã này."
                : "Người quét vẫn xem được thông tin. Cần phân bổ chi nhánh phục vụ để nhận báo sự cố công khai."}</p>
          )}
          {state.value.enabled && state.value.routingReady && !state.value.acceptingInquiries && (
            <button type="button" disabled={busy} onClick={() => void setPublic(true)}>
              Cập nhật chi nhánh tiếp nhận
            </button>
          )}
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
