const assert = require('node:assert/strict');
const catalog = require('./catalog.cjs');
const { fixtures: batches } = require('./batch-commitments.cjs');
const W = '/api/workorders/work-orders';
const S = '/api/service-requests';

// Distinct equipment and symptoms leave the original intake and QR examples available.
const visits = [
  { code: 'KT001', asset: 'SA-LO-002', offset: 0, hour: 19,
    title: 'Điều hòa báo lỗi cảm biến nhiệt độ',
    description: 'Màn hình báo lỗi cảm biến khi chuyển sang chế độ làm mát.' },
  { code: 'KT002', asset: 'SA-003', offset: 1, hour: 9,
    title: 'Cánh đảo gió không xoay',
    description: 'Cánh đảo gió kẹt ở vị trí đóng dù quạt vẫn hoạt động.' },
  { code: 'KT003', asset: 'MB-LO-001', offset: 1, hour: 14,
    title: 'Cửa tủ lạnh đóng không kín',
    description: 'Gioăng cửa bị hở, hơi lạnh thoát ra ngoài ở mép dưới cửa.' },
  { code: 'KT004', asset: 'SA-LO-003', offset: 0, hour: 19,
    title: 'Dàn lạnh đóng tuyết',
    description: 'Dàn lạnh xuất hiện lớp băng mỏng sau 20 phút vận hành.' },
];

function interval(date, hour) {
  const start = Date.parse(date + 'T00:00:00+07:00') + hour * 3600000;
  return { scheduledStart: new Date(start).toISOString(), scheduledEnd: new Date(start + 5400000).toISOString() };
}

async function seedTechnicianCalendar(r, admin, manager, token) {
  const api = (...args) => r.api(...args);
  const journal = r.state.calendar ??= {
    date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()),
    visits: {},
  };
  async function all(path) {
    const rows = [];
    for (let page = 1; ; page++) {
      const data = await api('GET', path + (path.includes('?') ? '&' : '?') + 'pageSize=100&page=' + page, admin);
      rows.push(...data.items);
      if (rows.length >= data.total) return rows;
      assert.ok(data.items.length, 'Incomplete demo list');
    }
  }
  const equipment = await all('/api/assets/equipment');
  const orders = await all(W + '?status=ASSIGNED,ACCEPTED,IN_PROGRESS,TRAVELLING,ON_HOLD');
  const occupied = [...orders];
  function available(technicianId, date, hour) {
    for (let i = 0; i < 14; i++) {
      const times = interval(catalog.dateOffset(date, i), hour);
      if (!occupied.some(o => o.currentTechnicianId === technicianId &&
        Date.parse(o.scheduledStart) < Date.parse(times.scheduledEnd) &&
        Date.parse(o.scheduledEnd) > Date.parse(times.scheduledStart))) return times;
    }
    throw new Error('No free demo time for ' + technicianId);
  }

  // Only repair the recorded original cases. Never move an operator's appointment.
  for (const [key, code] of [['DEMO-HCM-INPROGRESS', 'KT001'], ['DEMO-DN-ESTIMATE', 'KT004']]) {
    const entry = r.state.cases?.[key];
    const fixture = catalog.cases.find(c => c.key === key);
    const tech = catalog.technicians.find(t => t.employeeCode === code);
    const row = orders.find(o => o.id === entry?.workOrderId && o.serviceRequestId === entry.id &&
      o.equipmentId === fixture.equipmentId && o.currentTechnicianId === tech.id);
    if (!row || row.scheduledStart || row.scheduledEnd) continue;
    const times = available(tech.id, journal.date, 14);
    await api('PATCH', W + '/' + row.id, manager(fixture.branch), times);
    Object.assign(row, times);
  }
  const plan = catalog.plans.find(p => p.branch === 'DN');
  const tasks = await all('/api/maintenance/maintenance-tasks?planId=' + plan.id);
  const task = tasks.find(t => t.maintenancePlanId === plan.id && t.scheduledDate === r.state.date);
  const maintenance = orders.find(o => o.id === task?.workOrderId && o.maintenanceTaskId === task.id &&
    o.equipmentId === plan.equipmentId && o.currentTechnicianId === catalog.id(4003));
  if (maintenance && !maintenance.scheduledEnd &&
      Date.parse(maintenance.scheduledStart) === Date.parse(interval(task.scheduledDate, 0).scheduledStart)) {
    const times = available(maintenance.currentTechnicianId, task.scheduledDate, 8);
    await api('PATCH', W + '/' + maintenance.id, manager('DN'), times);
    Object.assign(maintenance, times);
  }

  for (const visit of visits) {
    const entry = journal.visits[visit.code] ??= {};
    if (entry.workOrderId) continue;
    const tech = catalog.technicians.find(t => t.employeeCode === visit.code);
    const branch = catalog.branches.find(b => b.id === tech.branchId);
    const actor = manager(branch.code);
    const original = [...catalog.equipment, ...batches].find(e => e.assetCode === visit.asset);
    const eq = equipment.find(e => e.assetCode === visit.asset && e.customerId === original.customerId &&
      e.customerSiteId === original.customerSiteId && e.modelId === original.modelId);
    assert.ok(eq, 'Missing calendar equipment: ' + visit.asset);
    const portal = token(eq.customerId === catalog.customers[0].id ? 'customer.admin@demo.local' : 'factory.admin@demo.local');
    const matches = await api('GET', S + '?q=' + encodeURIComponent(visit.title), actor);
    let sr = entry.requestId ? await api('GET', S + '/' + entry.requestId, actor)
      : matches.items.find(item => item.title === visit.title && item.equipmentId === eq.id);
    if (sr && !entry.requestId && sr.description !== visit.description) continue;
    if (!sr) {
      sr = await api('POST', S, portal, {
        equipmentId: eq.id, type: 'REPAIR', priority: 'NORMAL',
        title: visit.title, description: visit.description,
      }, 201);
    }
    entry.requestId = sr.id;
    r.save();
    if (sr.equipmentId !== eq.id || sr.title !== visit.title || sr.branchId !== tech.branchId) continue;
    const previous = (await api('GET', W + '?serviceRequestId=' + sr.id, actor)).items[0];
    if (previous) {
      entry.workOrderId = previous.id;
      r.save();
      continue;
    }
    if (sr.status === 'NEW') sr = await api('POST', S + '/' + sr.id + '/review', actor, {});
    if (sr.status !== 'REVIEWING') continue;
    const times = available(tech.id, catalog.dateOffset(journal.date, visit.offset), visit.hour);
    const order = await api('POST', W + '/quick-dispatch', actor, {
      serviceRequestId: sr.id, technicianId: tech.id, type: 'REPAIR', description: visit.description, ...times,
    }, 201);
    occupied.push(order);
    entry.workOrderId = order.id;
    r.save();
  }
}
module.exports = { seedTechnicianCalendar, visits, interval };
