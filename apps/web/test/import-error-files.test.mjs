import test from 'node:test';
import assert from 'node:assert/strict';
import { webTab } from './helpers/web-tab.mjs';

test('error files partition exact category sets and preserve original cells and related declarations across recovery', () => {
  const tab = webTab(() => { throw Error('Unexpected network'); });
  const spreadsheet = tab.load('features/equipment/spreadsheet.ts');
  const { importErrorSource, importErrorFiles } = tab.load('features/equipment/import-error-files.ts', { './spreadsheet': spreadsheet });
  const equipment = [0, 1, 2, 3].map(i => spreadsheet.withWorkbookSourceRow({ assetCode: `A-${i}`, serialNumber: `00000${i}`, customerCode: i === 3 ? 'OTHER' : 'KH', siteCode: 'SITE', maintenancePackageCode: 'WRONG', customNote: '  nguyên văn <&>  ' }, i + 5));
  const original = { 'Khách hàng và cơ sở': [{ customerCode: 'KH', customerAdminEmail: 'admin@example.com', contactPhone: '0900123456' }, { customerCode: 'OTHER', customerAdminEmail: 'other@example.com' }], 'Thiết bị bàn giao': equipment, 'Điều khoản dịch vụ': [] };
  for (let i = 0; i < 17; i++) original[`Ghi chú ${i}`] = [{ note: 'Không phải dữ liệu nhập' }];
  const source = JSON.parse(JSON.stringify(importErrorSource(original)));
  const outcomes = [
    { row: 5, valid: false, column: 'maintenancePackageCode', message: 'Sai gói' },
    { row: 6, valid: false, issues: [{ sheet: 'Thiết bị bàn giao', row: 6, column: 'manufacturerName', message: 'Sai tên hãng' }, { sheet: 'Thiết bị bàn giao', row: 6, column: 'maintenancePackageCode,maintenancePackageRevision', message: 'Sai gói' }] },
    { row: 7, valid: false, issues: [{ sheet: 'Thiết bị bàn giao', row: 7, column: 'maintenancePackageCode', message: 'Gói đã ngừng dùng' }, { sheet: 'Thiết bị bàn giao', row: 7, column: 'manufacturerCode', message: 'Sai hãng' }] },
    { row: 8, valid: true, classification: 'EXISTING' },
  ];
  const files = importErrorFiles(source, outcomes);
  assert.equal(files.length, 2);
  const single = files.find(file => file.key === 'package'), combined = files.find(file => file.key === 'manufacturer+package');
  assert.equal(single.count, 1);
  assert.equal(combined.count, 2);
  assert.match(combined.name, /hãng và gói bảo trì.xlsx$/);
  assert.equal(new Set(files.map(file => file.name)).size, 2);
  for (const file of files) {
    assert.equal(file.sheets.length, 3);
    const deviceSheet = file.sheets.find(sheet => sheet.name === 'Thiết bị bàn giao');
    assert.ok(deviceSheet.rows.every(row => row.assetCode !== 'A-3'));
    assert.ok(deviceSheet.headers.includes('customNote'));
    assert.equal(deviceSheet.rows[0].customNote, '  nguyên văn <&>  ');
    assert.equal(file.sheets.find(sheet => sheet.name === 'Khách hàng và cơ sở').rows.length, 1);
    const archive = new TextDecoder().decode(spreadsheet.makeXlsxWorkbook(file.sheets));
    assert.match(archive, /Chi tiết lỗi/);
    assert.match(archive, /admin@example.com/);
    assert.match(archive, /0900123456/);
    assert.doesNotMatch(archive, /other@example.com/);
    assert.match(archive, /t="inlineStr"/);
  }
  assert.equal(combined.sheets.find(sheet => sheet.name === 'Chi tiết lỗi').rows.length, 4);
  assert.equal(single.sheets.find(sheet => sheet.name === 'Thiết bị bàn giao').rows[0].serialNumber, '000000');
  assert.equal(importErrorFiles(source, [{ row: 5, valid: false }, { row: 5, valid: true }]).length, 0);
});
