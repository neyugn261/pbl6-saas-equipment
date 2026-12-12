import { workbookSourceRow, type SheetRow, type WorkbookSheet } from './spreadsheet';

export type RejectedImportRow = {
  row: number;
  valid: boolean;
  column?: string;
  message?: string;
  sheet?: string;
  issues?: { sheet: string; row: number; column: string; message: string; suggestion?: string }[];
};
export type ImportErrorSource = { workbook: Record<string, SheetRow[]>; rowNumbers: number[] };
const inputSheets = ['Thiết bị bàn giao', 'Khách hàng và cơ sở'];

const categories = [
  ['batch', 'lô tiếp nhận', /^(batchCode|documentNo|documentDate|deliveryEvidence)$/],
  ['manufacturer', 'hãng', /^manufacturer/],
  ['category', 'loại thiết bị', /^category/],
  ['model', 'model', /^(modelId|modelCode|modelName|modelCatalog)$/],
  ['package', 'gói bảo trì', /^(maintenance|maintenancePackage|frequency|firstDueDate|fixedDates)/],
  ['warranty', 'bảo hành', /^(warranty|policyCode|policyVersion|effectiveDate|endDate|durationMonths)/],
  ['identity', 'định danh thiết bị', /^(assetCode|serialNumber)$/],
  ['customer', 'khách hàng và liên hệ', /^(customer|contact|handoverContact)/],
  ['location', 'cơ sở và vị trí', /^(site|location)/],
  ['delivery', 'ngày và bàn giao', /^(purchaseDate|actualHandoverDate|handoverDate|installationDate|commissionedDate|deliveryMethod|sellerHandoverStatus)$/],
] as const;

export function importErrorSource(workbook: Record<string, SheetRow[]>): ImportErrorSource {
  return { workbook: Object.fromEntries(Object.entries(workbook).filter(([name]) => inputSheets.includes(name))), rowNumbers: (workbook['Thiết bị bàn giao'] ?? []).map(workbookSourceRow) };
}

export function conflictingWorkbookDocuments(rows: SheetRow[]) {
  const dates = new Map<string, Set<string>>();
  const keyOf = (row: SheetRow) => JSON.stringify(['batchCode', 'customerCode', 'documentNo'].map(field => (row[field] ?? '').trim().normalize('NFC').toUpperCase()));
  for (const row of rows) {
    if (!row.documentNo?.trim() || !row.documentDate?.trim()) continue;
    const key = keyOf(row), values = dates.get(key) ?? new Set<string>();
    values.add(row.documentDate.trim()); dates.set(key, values);
  }
  return new Set(rows.flatMap((row, index) => (dates.get(keyOf(row))?.size ?? 0) > 1 ? [workbookSourceRow(row, index)] : []));
}

function groupCategories(row: RejectedImportRow) {
  const columns = (row.issues?.length ? row.issues.map(issue => issue.column) : [row.column ?? ''])
    .flatMap(column => column.split(/[,;]\s*/));
  const matches = categories.filter(([, , pattern]) => columns.some(column => pattern.test(column)));
  return matches.length ? matches.map(([id, label]) => ({ id, label })) : [{ id: 'equipment', label: 'thông tin thiết bị' }];
}

export function importErrorFiles(source: ImportErrorSource, outcomes: RejectedImportRow[]) {
  const groups = new Map<string, { labels: string[]; rows: RejectedImportRow[] }>();
  // One outcome per physical source row. Successful/existing records never enter error files.
  for (const row of new Map(outcomes.map(row => [row.row, row])).values()) {
    if (row.valid) continue;
    const kinds = groupCategories(row), key = kinds.map(kind => kind.id).join('+');
    const group = groups.get(key) ?? { labels: kinds.map(kind => kind.label), rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  const allEquipment = source.workbook['Thiết bị bàn giao'] ?? [];
  const byLine = new Map(allEquipment.map((row, index) => [source.rowNumbers[index], row]));
  const headersOf = (rows: SheetRow[]) => [...new Set(rows.flatMap(row => Object.keys(row)))];
  const normalized = (value?: string) => (value ?? '').trim().normalize('NFC');
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).flatMap(([key, group], index) => {
    const rejected = group.rows.filter(row => byLine.has(row.row));
    if (!rejected.length) return [];
    const equipment = rejected.map(row => byLine.get(row.row)!);
    const customerCodes = new Set(equipment.map(row => normalized(row.customerCode)));
    const sheets: WorkbookSheet[] = Object.entries(source.workbook).filter(([name]) => inputSheets.includes(name)).map(([name, rows]) => ({
      name, headers: headersOf(rows), rows: name === 'Thiết bị bàn giao' ? equipment
        : name === 'Khách hàng và cơ sở' ? rows.filter(row => customerCodes.has(normalized(row.customerCode)))
        : rows,
    }));
    sheets.push({ name: 'Chi tiết lỗi', headers: ['Dòng trong file gốc', 'Mã thiết bị', 'Số sê-ri', 'Nhóm lỗi', 'Sheet cần sửa', 'Dòng cần sửa trong file gốc', 'Cột cần sửa', 'Nội dung lỗi', 'Gợi ý'],
      rows: rejected.flatMap(row => (row.issues?.length ? row.issues : [{ sheet: row.sheet ?? 'Thiết bị bàn giao', row: row.row, column: row.column ?? '', message: row.message ?? 'Cần đối chiếu thông tin.' }]).map(issue => ({
        'Dòng trong file gốc': String(row.row), 'Mã thiết bị': byLine.get(row.row)!.assetCode ?? '', 'Số sê-ri': byLine.get(row.row)!.serialNumber ?? '',
        'Nhóm lỗi': group.labels.join(' và '), 'Sheet cần sửa': issue.sheet, 'Dòng cần sửa trong file gốc': String(issue.row),
        'Cột cần sửa': issue.column, 'Nội dung lỗi': issue.message, 'Gợi ý': issue.suggestion ?? 'Sửa dữ liệu, sau đó nhập lại file này.',
      }))),
    });
    const label = group.labels.join(' và ');
    // Cap filename length without dropping the complete, readable label shown in the UI/report.
    const filename = `Danh sách thiết bị lỗi ${label}`;
    return [{ key, label, count: rejected.length, name: `${filename.length > 160 ? filename.slice(0, 150) + '-' + (index + 1) : filename}.xlsx`, sheets }];
  });
}
