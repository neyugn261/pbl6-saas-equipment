const test = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('./catalog.cjs');
const { visits, interval, seedTechnicianCalendar } = require('./technician-calendar.cjs');

test('demo calendar preserves existing hours, moves around collisions and only fills tracked jobs', async () => {
  const date = '2026-12-27';
  const repair = catalog.cases.find(c => c.key === 'DEMO-HCM-INPROGRESS');
  const order = { id: 'wo', serviceRequestId: 'sr', currentTechnicianId: catalog.id(4001), equipmentId: repair.equipmentId };
  const other = { ...order, id: 'other', ...interval(date, 14) };
  const maintenance = { id: 'maintenance', maintenanceTaskId: 'task', equipmentId: catalog.plans[1].equipmentId,
    currentTechnicianId: catalog.id(4003), scheduledStart: interval(date, 0).scheduledStart };
  const writes = [];
  const runtime = {
    state: { date, cases: { [repair.key]: { id: 'sr', workOrderId: 'wo' } },
      calendar: { date, visits: Object.fromEntries(visits.map(v => [v.code, { workOrderId: v.code }])) } },
    api(method, path, token, body) {
      if (method === 'PATCH') {
        writes.push([path, token, body]);
        return Object.assign(path.endsWith('/wo') ? order : maintenance, body);
      }
      assert.equal(method, 'GET');
      const items = path.includes('maintenance-tasks')
        ? [{ id: 'task', maintenancePlanId: catalog.plans[1].id, workOrderId: maintenance.id, scheduledDate: date }]
        : path.includes('work-orders') ? [order, other, maintenance] : [];
      return { items, total: items.length };
    },
  };
  for (let i = 0; i < 2; i++) await seedTechnicianCalendar(runtime, 'admin', branch => branch);
  assert.deepEqual(writes, [
    ['/api/workorders/work-orders/wo', 'HCM', interval('2026-12-28', 14)],
    ['/api/workorders/work-orders/maintenance', 'DN', interval(date, 8)],
  ]);
  assert.equal(other.scheduledStart, '2026-12-27T07:00:00.000Z');
});
