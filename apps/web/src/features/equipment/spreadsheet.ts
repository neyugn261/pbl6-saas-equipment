export type SheetRow = Record<string, string>;
const sourceRows = new WeakMap<SheetRow, number>();
export const workbookSourceRow = (row: SheetRow, index: number) => sourceRows.get(row) ?? index + 2;

export async function parseCsvFile(file: File): Promise<SheetRow[]> {
  const source = (await file.text()).replace(/^\uFEFF/, "");
  const records: { row: string[]; line: number }[] = [];
  let row: string[] = [], cell = "", quoted = false;
  let line = 1, firstLine = 1;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') quoted = false;
      else {
        cell += char;
        if (char === "\n" || (char === "\r" && source[i + 1] !== "\n")) line++;
      }
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === "," || char === "\r" || char === "\n") {
      row.push(cell.trim()); cell = "";
      if (char !== ",") {
        if (row.some(Boolean)) records.push({ row, line: firstLine });
        row = [];
        if (char === "\r" && source[i + 1] === "\n") i++;
        firstLine = ++line;
      }
    } else cell += char;
  }
  if (quoted) throw new Error("Tệp CSV có dấu ngoặc kép chưa đóng.");
  row.push(cell.trim());
  if (row.some(Boolean)) records.push({ row, line: firstLine });
  const headers = records.shift()?.row ?? [];
  if (!headers.length || new Set(headers).size !== headers.length) throw new Error("Dòng tiêu đề CSV trống hoặc có cột trùng.");
  return records.map(({ row: values, line }) => {
    if (values.length > headers.length) throw new Error(`Dòng ${line} có nhiều ô hơn tiêu đề.`);
    const parsed = Object.fromEntries(headers.map((header, i) => {
      const value = values[i] ?? "";
      return [header, /^'[\s]*[=+@-]/.test(value) ? value.slice(1) : value];
    }));
    sourceRows.set(parsed, line);
    return parsed;
  });
}

export function withWorkbookSourceRow(row: SheetRow, line: number): SheetRow {
  sourceRows.set(row, line);
  return row;
}

export function protectCsvCell(value: unknown) {
  const text = value == null ? "" : String(value);
  return /^[\s]*[=+@-]/.test(text) ? `'${text}` : text;
}

export function makeCsv(headers: string[], rows: SheetRow[]) {
  const quote = (value: unknown) => `"${protectCsvCell(value).replaceAll('"', '""')}"`;
  return `\uFEFF${[headers, ...rows.map(row => headers.map(key => row[key] ?? ""))]
    .map(line => line.map(quote).join(",")).join("\r\n")}`;
}

const encoder = new TextEncoder();
function crc32(bytes: Uint8Array) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ -1) >>> 0;
}
function concat(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}
function u16(view: DataView, offset: number, value: number) { view.setUint16(offset, value, true); }
function u32(view: DataView, offset: number, value: number) { view.setUint32(offset, value, true); }

function zipStore(files: Record<string, string>) {
  const local: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = encoder.encode(name), body = encoder.encode(content), crc = crc32(body);
    const header = new Uint8Array(30 + nameBytes.length), view = new DataView(header.buffer);
    u32(view, 0, 0x04034b50); u16(view, 4, 20); u16(view, 6, 0); u16(view, 8, 0);
    u32(view, 14, crc); u32(view, 18, body.length); u32(view, 22, body.length);
    u16(view, 26, nameBytes.length); u16(view, 28, 0); header.set(nameBytes, 30);
    local.push(header, body);
    const entry = new Uint8Array(46 + nameBytes.length), cv = new DataView(entry.buffer);
    u32(cv, 0, 0x02014b50); u16(cv, 4, 20); u16(cv, 6, 20); u16(cv, 8, 0); u16(cv, 10, 0);
    u32(cv, 16, crc); u32(cv, 20, body.length); u32(cv, 24, body.length);
    u16(cv, 28, nameBytes.length); u16(cv, 30, 0); u16(cv, 32, 0); u16(cv, 34, 0); u16(cv, 36, 0);
    u32(cv, 38, 0); u32(cv, 42, offset); entry.set(nameBytes, 46); central.push(entry);
    offset += header.length + body.length;
  }
  const directory = concat(central), locals = concat(local), end = new Uint8Array(22), view = new DataView(end.buffer);
  u32(view, 0, 0x06054b50); u16(view, 8, central.length); u16(view, 10, central.length);
  u32(view, 12, directory.length); u32(view, 16, locals.length); u16(view, 20, 0);
  return concat([locals, directory, end]);
}

const xml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
const columnName = (index: number) => {
  let value = "", n = index + 1;
  while (n) { const r = (n - 1) % 26; value = String.fromCharCode(65 + r) + value; n = Math.floor((n - 1) / 26); }
  return value;
};

export type WorkbookSheet = {
  report?: {company:string;period:string};
  name: string;
  headers: string[];
  rows: SheetRow[];
};

function worksheetXml(headers: string[], rows: SheetRow[]) {
  const table = [headers, ...rows.map(row => headers.map(key => row[key] ?? ""))];
  const sheetRows = table.map((row, ri) => `<row r="${ri + 1}">${row.map((value, ci) => {
    const ref = `${columnName(ci)}${ri + 1}`;
    // Inline strings preserve business codes, serials, phone numbers and leading zeroes.
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(String(value ?? ""))}</t></is></c>`;
  }).join("")}</row>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`;
}

function reportXml(sheet: WorkbookSheet) {
 const {headers,rows,name,report}=sheet;
 const table=[[name],[report!.company+" · "+report!.period],headers,...rows.map(row=>headers.map(h=>row[h]??""))];
 const end=columnName(headers.length-1);
 const cells=table.map((row,i)=>'<row r="'+(i+1)+'" ht="'+(i===0?30:24)+'" customHeight="1">'+row.map((v,j)=>{
 const ref=columnName(j)+(i+1);
 if(i>2 && headers[j].includes("(VND)") && /^-?\d{1,15}(?:\.\d+)?$/.test(String(v)))return '<c r="'+ref+'" s="3"><v>'+v+'</v></c>';
 return '<c r="'+ref+'" s="'+(i===0?1:i===2?2:0)+'" t="inlineStr"><is><t xml:space="preserve">'+xml(String(v))+'</t></is></c>';
 }).join("")+"</row>").join("");
 return '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" state="frozen"/></sheetView></sheetViews><cols>'+headers.map((h,j)=>'<col min="'+(j+1)+'" max="'+(j+1)+'" width="'+Math.min(50,Math.max(22,h.length+6,rows.slice(0,100).reduce((w,r)=>Math.max(w,String(r[h]??"").length+3),0)))+'" customWidth="1"/>').join("")+'</cols><sheetData>'+cells+'</sheetData><autoFilter ref="A3:'+end+table.length+'"/><mergeCells count="2"><mergeCell ref="A1:'+end+'1"/><mergeCell ref="A2:'+end+'2"/></mergeCells></worksheet>';
}

export function makeXlsxWorkbook(sheets: WorkbookSheet[]) {
  if (!sheets.length || sheets.length > 20) throw new Error("Workbook must contain 1–20 sheets.");
  const names = new Set<string>();
  for (const sheet of sheets) {
    if (!sheet.name.trim() || sheet.name.length > 31 || /[\\/*?:[\]]/.test(sheet.name) || names.has(sheet.name))
      throw new Error("Workbook sheet names must be unique and valid in Excel.");
    names.add(sheet.name);
  }
  const overrides = sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("");
  const workbookSheets = sheets.map((sheet, index) => `<sheet name="${xml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("");
  const relationships = sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("");
  const files: Record<string, string> = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${overrides}</Types>`,
    "_rels/.rels": '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${workbookSheets}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationships}</Relationships>`,
  };
  if(sheets.some(sheet=>sheet.report)){
    files["[Content_Types].xml"]=files["[Content_Types].xml"].replace("</Types>",'<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
    files["xl/_rels/workbook.xml.rels"]=files["xl/_rels/workbook.xml.rels"].replace("</Relationships>",'<Relationship Id="rStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    files["xl/styles.xml"]='<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0&quot; ₫&quot;"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="12"/><color rgb="FFFFFFFF"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF213D39"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFAA4925"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf fontId="1" fillId="2" borderId="0" numFmtId="0" xfId="0" applyFont="1" applyFill="1"/><xf fontId="1" fillId="3" borderId="0" numFmtId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  }
  sheets.forEach((sheet, index) => { files[`xl/worksheets/sheet${index + 1}.xml`] = sheet.report ? reportXml(sheet) : worksheetXml(sheet.headers, sheet.rows); });
  return zipStore(files);
}

export function makeXlsx(headers: string[], rows: SheetRow[], sheetName = "Equipment") {
  return makeXlsxWorkbook([{ name: sheetName, headers, rows }]);
}

async function findEntry(bytes: Uint8Array, filename: string, limit?: number) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error("Tệp XLSX không có chỉ mục ZIP hợp lệ.");
  const count = view.getUint16(end + 10, true), directory = view.getUint32(end + 16, true), decoder = new TextDecoder();
  let cursor = directory;
  for (let i = 0; i < count; i++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error("Chỉ mục XLSX bị lỗi.");
    const method = view.getUint16(cursor + 10, true), compressed = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true), extra = view.getUint16(cursor + 30, true), comment = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true), name = decoder.decode(bytes.slice(cursor + 46, cursor + 46 + nameLength));
    if (name === filename) {
      if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error("Dữ liệu XLSX bị lỗi.");
      const localName = view.getUint16(localOffset + 26, true), localExtra = view.getUint16(localOffset + 28, true);
      const start = localOffset + 30 + localName + localExtra, part = bytes.slice(start, start + compressed);
      if (limit !== undefined && (view.getUint32(cursor + 24, true) > limit || part.byteLength > limit))
        throw new Error("Dữ liệu sau khi giải nén XLSX quá lớn.");
      if (method === 0) return part;
      if (method !== 8 || typeof DecompressionStream === "undefined") throw new Error("Trình duyệt không hỗ trợ giải nén XLSX này.");
      const content = new Blob([part]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      let decompressed = 0;
      const bounded = limit === undefined ? content : content.pipeThrough(new TransformStream({
        transform(chunk: Uint8Array, controller) {
          decompressed += chunk.byteLength;
          if (decompressed > limit) throw new Error("Dữ liệu sau khi giải nén XLSX quá lớn.");
          controller.enqueue(chunk);
        },
      }));
      return new Uint8Array(await new Response(bounded).arrayBuffer());
    }
    cursor += 46 + nameLength + extra + comment;
  }
  return null;
}

export function excelDate(value: string) {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return value;
  const date = new Date(Date.UTC(1899, 11, 30) + Number(value) * 86400000);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : value;
}

export function mapImportRows(rows: SheetRow[], mapping: Record<string, string>, excelDates = false): SheetRow[] {
  const dates = new Set(['purchaseDate', 'handoverDate', 'installationDate']);
  return rows.map(row => Object.fromEntries(Object.entries(mapping).map(([field, header]) => {
    const value = header ? row[header] ?? '' : '';
    return [field, excelDates && dates.has(field) ? excelDate(value) : value];
  })));
}

const xmlElements = (node: Document | Element, name: string) =>
  Array.from(node.getElementsByTagNameNS("*", name));

function parseWorksheet(bytes: Uint8Array, shared: string[]) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(new TextDecoder().decode(bytes), "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("Không đọc được nội dung trang tính XLSX.");
  const matrix = xmlElements(doc, "row").map((row, rowIndex) => {
    const cells = new Map<number, string>();
    for (const cell of xmlElements(row, "c")) {
      const ref = cell.getAttribute("r") ?? "A1", col = ref.match(/^[A-Z]+/)?.[0] ?? "A";
      const index = [...col].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
      const type = cell.getAttribute("t"), value = xmlElements(cell, "v")[0]?.textContent ?? "";
      const text = type === "s" ? shared[Number(value)] ?? "" : type === "inlineStr" ? xmlElements(cell, "t").map(t => t.textContent ?? "").join("") : value;
      cells.set(index, text.trim());
    }
    return { sourceRow: Number(row.getAttribute("r")) || rowIndex + 1, values: Array.from({ length: Math.max(-1, ...cells.keys()) + 1 }, (_, i) => cells.get(i) ?? "") };
  }).filter(row => row.values.some(Boolean));
  const headers = (matrix.shift()?.values ?? []).map(value => value.trim());
  if (!headers.length || new Set(headers).size !== headers.length) throw new Error("Dòng tiêu đề XLSX trống hoặc có cột trùng.");
  const dateFields = new Set(["purchaseDate", "handoverDate", "installationDate", "commissionedDate", "effectiveDate", "signedDate", "documentDate", "actualHandoverDate", "endDate"]);
  return matrix.map(({ values, sourceRow }) => {
    if (values.length > headers.length) throw new Error("Một dòng XLSX có nhiều ô hơn tiêu đề.");
    const result = Object.fromEntries(headers.map((header, i) => {
      const value = values[i] ?? "";
      return [header, dateFields.has(header) ? excelDate(value) : value];
    }));
    sourceRows.set(result, sourceRow);
    return result;
  });
}

export async function parseXlsxWorkbook(file: File, maxEntryBytes = 5000000): Promise<Record<string, SheetRow[]>> {
  if (file.size > 5000000) throw new Error("Tệp XLSX vượt quá 5 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sharedBytes = await findEntry(bytes, "xl/sharedStrings.xml", maxEntryBytes);
  const parser = new DOMParser();
  const sharedDoc = sharedBytes ? parser.parseFromString(new TextDecoder().decode(sharedBytes), "application/xml") : null;
  const shared = sharedDoc ? xmlElements(sharedDoc, "si").map(si => xmlElements(si, "t").map(t => t.textContent ?? "").join("")) : [];
  const workbookBytes = await findEntry(bytes, "xl/workbook.xml", maxEntryBytes);
  const relsBytes = await findEntry(bytes, "xl/_rels/workbook.xml.rels", maxEntryBytes);
  if (!workbookBytes || !relsBytes) throw new Error("Tệp XLSX thiếu danh sách trang tính.");
  const workbook = parser.parseFromString(new TextDecoder().decode(workbookBytes), "application/xml");
  const rels = parser.parseFromString(new TextDecoder().decode(relsBytes), "application/xml");
  if (workbook.querySelector("parsererror") || rels.querySelector("parsererror")) throw new Error("Danh sách trang tính XLSX không hợp lệ.");
  const relationById = new Map(xmlElements(rels, "Relationship").map(rel => [rel.getAttribute("Id") ?? "", rel.getAttribute("Target") ?? ""]));
  const result: Record<string, SheetRow[]> = {};
  for (const sheet of xmlElements(workbook, "sheet")) {
    const name = sheet.getAttribute("name") ?? "";
    const relationId = sheet.getAttribute("r:id") ?? sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") ?? "";
    const target = relationById.get(relationId);
    if (!name || !target || Object.hasOwn(result, name)) throw new Error("Tệp XLSX có tên hoặc liên kết trang tính không hợp lệ.");
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
    const sheetBytes = await findEntry(bytes, path, maxEntryBytes);
    if (!sheetBytes) throw new Error(`Không tìm thấy nội dung trang tính “${name}”.`);
    result[name] = parseWorksheet(sheetBytes, shared);
  }
  if (!Object.keys(result).length) throw new Error("Tệp XLSX không có trang tính.");
  return result;
}

export async function parseXlsx(file: File, maxEntryBytes?: number): Promise<SheetRow[]> {
  const workbook = await parseXlsxWorkbook(file, maxEntryBytes);
  return Object.values(workbook)[0] ?? [];
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob), anchor = document.createElement("a");
  anchor.href = url; anchor.download = filename; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
