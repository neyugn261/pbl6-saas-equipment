import test from "node:test";
import assert from "node:assert/strict";
import { webTab } from "./helpers/web-tab.mjs";

test("handover workbook writer creates separate linked sheets and keeps codes as text", () => {
  const tab = webTab(async () => { throw new Error("Unexpected fetch"); });
  const { makeXlsxWorkbook } = tab.load("features/equipment/spreadsheet.ts");
  const bytes = makeXlsxWorkbook([
    { name: "Khách hàng và cơ sở", headers: ["customerCode", "siteCode"], rows: [{ customerCode: "KH-0001", siteCode: "CS-0001" }] },
    { name: "Thiết bị bàn giao", headers: ["modelCode", "serialNumber"], rows: [{ modelCode: "IPH15", serialNumber: "000000000001" }] },
    { name: "Điều khoản dịch vụ", headers: ["policyCode", "policyVersion"], rows: [{ policyCode: "BH-0001", policyVersion: "02" }] },
  ]);
  const archive = new TextDecoder().decode(bytes);
  assert.match(archive, /sheet name="Khách hàng và cơ sở" sheetId="1" r:id="rId1"/);
  assert.match(archive, /sheet name="Thiết bị bàn giao" sheetId="2" r:id="rId2"/);
  assert.match(archive, /sheet name="Điều khoản dịch vụ" sheetId="3" r:id="rId3"/);
  assert.match(archive, /xl\/worksheets\/sheet3\.xml/);
  assert.match(archive, /000000000001/);
  assert.match(archive, /BH-0001/);
});

test("workbook writer rejects invalid or duplicate Excel sheet names", () => {
  const tab = webTab(async () => { throw new Error("Unexpected fetch"); });
  const { makeXlsxWorkbook } = tab.load("features/equipment/spreadsheet.ts");
  assert.throws(() => makeXlsxWorkbook([
    { name: "Equipment", headers: ["code"], rows: [] },
    { name: "Equipment", headers: ["code"], rows: [] },
  ]), /unique and valid/);
  assert.throws(() => makeXlsxWorkbook([
    { name: "Bad/Sheet", headers: ["code"], rows: [] },
  ]), /unique and valid/);
});
