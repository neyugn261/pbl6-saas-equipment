import test from "node:test";
import assert from "node:assert/strict";
import { hooks, nodes, settle, webTab } from "./helpers/web-tab.mjs";
import { detailUI, expand } from "./helpers/service-detail.mjs";
import { draftHook } from "./helpers/draft.mjs";

const available = (data) => ({ status: "AVAILABLE", data });
const emptyPage = { items: [], total: 0, page: 1, pageSize: 20 };
const unavailable = { status: "UNAVAILABLE", data: null };
const dossier = {
  equipment: {
    id: "equipment-id",
    assetCode: "EQ-01",
    serialNumber: "SER-01",
    displayName: "Máy bơm nước",
    status: "ACTIVE",
    technicalSpecifications: { "Công suất": "2 kW" },
  },
  warranties: [],
  calendarCoverage: { result: "IN_WARRANTY" },
  operationalCondition: { status: "UNKNOWN" },
  profileCompleteness: {
    missingFields: ["commissionedDate"],
    legacyHistoryMayBeIncomplete: false,
  },
  customer: available({ name: "Nhà máy A" }),
  site: available({ name: "Xưởng A" }),
  location: available({ name: "Tầng 1" }),
  contacts: available([]),
  requests: available(emptyPage),
  workOrders: unavailable,
  maintenance: unavailable,
  maintenanceHistory: available(emptyPage),
  timelinePreview: emptyPage,
  latestRecordedService: { entry: null },
  asOf: "2026-11-06T02:00:00Z",
};
function setup(name, asset = dossier, kind = "plan", overrides = {}) {
  const calls = [],
    h = hooks(),
    tab = webTab(async () => {}),
    session = {
      ...tab.session,
      useSession: () => ({
        profile: {
          id: "manager",
          tenantId: "tenant",
          roles: ["SERVICE_MANAGER"],
          userType: "TENANT_STAFF",
          ...overrides.profile,
        },
      }),
    };
  tab.window.setInterval = () => 1;
  tab.window.clearInterval = () => {};
  const api = {
    assetM2: async (path) => {
      calls.push(path);
      return path.endsWith("/dossier")
        ? asset
        : { displayName: "Máy bơm nước", assetCode: "EQ-01" };
    },
    maintenance: async (path) => {
      calls.push(path);
      if (path.startsWith("/maintenance-tasks?")) {
        const items = overrides.tasks ?? [];
        return { ...emptyPage, items, total: items.length };
      }
      const task = {id:"record", maintenancePlanId:"plan", scheduledDate:"2026-09-30", status:"PENDING", ...overrides.task};
      if (/^\/maintenance-tasks\/[^/]+$/.test(path)) return task;
      return path.includes("/history?")
        ? overrides.history ?? emptyPage
        : path.includes("/journey?")
          ? {
              task,
              history: overrides.history ?? emptyPage,
              replacements: [
                {
                  requestId: "request-id",
                  replacementWorkOrderId: "replacement-uuid",
                  status: "PENDING",
                },
              ],
              workOrders: [
                { workOrderId: "old-order-uuid", state: "CANCELLED" },
              ],
              allowedActions: [],
              waitingFor: "WORK_ORDER_SERVICE",
              ...overrides.journey,
            }
          : {
              id: kind === "task" ? "plan" : "record",
              name: "Bảo trì bơm",
              status: kind === "task" ? "PENDING" : "ACTIVE",
              equipmentId: "equipment-id",
              frequencyValue: 1,
              frequencyUnit: "MONTH",
              nextDueDate: "2026-12-31",
              ...overrides.maintenance,
            };
    },
    workorders: async (path) => {
      calls.push(path);
      if (overrides.workorders) return overrides.workorders(path);
      return path.startsWith("/work-orders?")
        ? emptyPage
        : { workOrderNo: "WO-01" };
    },
  };
  const ui = { ...detailUI(tab, h), ServiceSections: ({items})=>h.jsx.jsx('sections',{labels:items.map(item=>item.label),children:items.map(item=>item.content)}) };
  const mod = tab.load("routes/M2Pages.tsx", {
    '../features/equipment/EquipmentResponsibility': { __esModule: true, default: 'equipment-responsibility' },
    './administration-ui': { AdminDialog: 'admin-dialog' },
    './equipment-registration.css': {},
    'lucide-react': { Eye: 'icon' },
    react: h.react,
    "react/jsx-runtime": h.jsx,
    "react-router-dom": {
      Link: "a",
      useNavigate: () => overrides.navigate ?? (() => {}),
      useParams: () => ({ id: "record" }),
      useLocation: () => ({
        pathname: overrides.profile?.userType === "CUSTOMER" ? "/portal/maintenance/record" : "/app/maintenance/record",
        state: overrides.entry,
        search: `?kind=${kind}`,
      }),
    },
    "../api/client": { ...tab.client, api },
    "../components/Badges": {
      StatusBadge: ({ status, label }) => h.jsx.jsx('span', { children: label ?? status }),
      PriorityBadge: ({ priority }) => h.jsx.jsx('span', { children: priority }),
    },
    "../auth/session": session,
    "../display-names": tab.load("display-names.ts"),
    "./DossierQr": { __esModule: true, default: "dossier-qr" },
    "../features/attachments/AttachmentsPanel": {
      AttachmentsPanel: "attachments",
    },
    "./ModelPolicyPanels": {
      MaintenancePolicyDetails: "policy",
      WorkOrderChecklist: "checklist",
      AppliedPolicyPanel: "applied-policy",
    },
    "../features/workspace/ServiceDetailUI": ui,
    "../features/workspace/EquipmentPartsHistory": { __esModule: true, default: "parts-history" },
    "../features/workspace/WorkOrderReadiness": { WorkOrderLocation: "work-location" },
    "../features/workspace/TechnicianOrderContext": { default: "technician-context" },
    "../features/workspace/MaintenancePlanningPanel": {
      EquipmentPlanningContextCard: "equipment-planning-context",
    },
    "../features/workspace/use-form-draft": draftHook(tab,h,session),
    "../features/workspace/ui-values":tab.load('features/workspace/ui-values.ts'),
    "../features/workspace/service-detail-data": tab.load(
      "features/workspace/service-detail-data.ts",
    ),
    "../features/workspace/WorkspaceUI": {
      EmptyState: ({ title, description }) => h.jsx.jsx('div', { children: [title, description] }),
      EntityPicker: "picker",
      RelatedName: "related-name",
      Pagination: "pagination",
    },
  });
  return { calls, render: () => h.render(() => expand(mod[name](overrides.props ?? {}))) };
}
function text(tree) {
  if (typeof tree === "string" || typeof tree === "number") return String(tree);
  if (Array.isArray(tree)) return tree.map(text).join(" ");
  return tree?.props ? text(tree.props.children) : "";
}

test('technician dossier retains scoped, paginated schedules with inclusive Vietnam dates and rejects invalid ranges', async () => {
  const s = setup('TechnicianPage', dossier, 'plan', { workorders: path => path.startsWith('/technicians/')
    ? { id: 'record', employeeCode: 'KT-01', fullName: 'Nguyễn Văn A', status: 'AVAILABLE', branchName: 'Chi nhánh HCM', branchCode: 'HCM', userId: 'PRIVATE_USER', branchId: 'PRIVATE_BRANCH', skills: [{ skillId: 'skill', name: 'Sửa bơm', level: 4 }] }
    : { items: [{ id: 'order', workOrderNo: 'WO-01', title: 'Kiểm tra bơm', type: 'INSPECTION', status: 'ASSIGNED' }], total: 41 } });
  s.render(); await settle(); s.render(); await settle();
  let tree = s.render();
  assert.match(text(tree), /Nguyễn Văn A/);
  assert.match(text(tree), /Chi nhánh HCM/);
  assert.match(text(tree), /Mức\s+4/);
  assert.doesNotMatch(text(tree), /PRIVATE_USER|PRIVATE_BRANCH/);
  assert.match(text(tree), /Chưa có lịch dự kiến/);
  nodes(tree, node => node.type === 'pagination')[0].props.onChange(2);
  s.render(); await settle(); tree = s.render();
  assert.equal(new URL(s.calls.filter(path => path.startsWith('/work-orders?')).at(-1), 'http://local').searchParams.get('page'), '2');
  nodes(tree, node => node.props['aria-label'] === 'Trạng thái công việc')[0].props.onChange({ target: { value: 'ASSIGNED,ACCEPTED,TRAVELLING,IN_PROGRESS,ON_HOLD' } });
  tree = s.render();
  nodes(tree, node => node.props['aria-label'] === 'Từ ngày dự kiến')[0].props.onChange({ target: { value: '2026-11-23' } });
  tree = s.render();
  nodes(tree, node => node.props['aria-label'] === 'Đến ngày dự kiến')[0].props.onChange({ target: { value: '2026-11-24' } });
  s.render(); await settle(); tree = s.render();
  const url = new URL(s.calls.filter(path => path.startsWith('/work-orders?')).at(-1), 'http://local');
  assert.equal(url.searchParams.get('technicianId'), 'record');
  assert.equal(url.searchParams.get('page'), '1');
  assert.equal(url.searchParams.get('sort'), 'scheduledStart');
  assert.equal(url.searchParams.get('scheduledFrom'), '2026-11-22T17:00:00.000Z');
  assert.equal(url.searchParams.get('scheduledTo'), '2026-11-24T16:59:59.999Z');
  assert.equal(url.searchParams.get('status'), 'ASSIGNED,ACCEPTED,TRAVELLING,IN_PROGRESS,ON_HOLD');
  const calls = s.calls.length;
  nodes(tree, node => node.props['aria-label'] === 'Đến ngày dự kiến')[0].props.onChange({ target: { value: '2026-11-22' } });
  tree = s.render(); await settle();
  assert.equal(s.calls.length, calls);
  assert.match(text(tree), /ngày kết thúc phải sau hoặc bằng ngày bắt đầu/);
  assert.equal(nodes(tree, node => node.type === 'table').length, 0);
  nodes(tree, node => node.type === 'button' && node.props.children === 'Xóa bộ lọc')[0].props.onClick();
  s.render(); await settle(); tree = s.render();
  assert.equal(nodes(tree, node => node.props['aria-label'] === 'Từ ngày dự kiến')[0].props.value, '');
  assert.ok(nodes(tree, node => node.type === 'a' && node.props.to === '/app/work-orders/order').length);
  assert.equal(new URL(s.calls.filter(path => path.startsWith('/work-orders?')).at(-1), 'http://local').searchParams.has('scheduledFrom'), false);
});

test('a denied technician profile never reads assignments or renders a false empty schedule', async () => {
  const s = setup('TechnicianPage', dossier, 'plan', { workorders: () => { throw new Error('Không có quyền xem hồ sơ'); } });
  s.render(); await settle(); const tree = s.render();
  assert.match(text(tree), /Không có quyền xem hồ sơ/);
  assert.equal(s.calls.filter(path => path.startsWith('/work-orders?')).length, 0);
  assert.doesNotMatch(text(tree), /Chưa có công việc phù hợp|0 lệnh/);
});
test("equipment dossier keeps partial failures visible, translates missing fields, and never uses equipment ID as a Work Order attachment ID", async () => {
  const s = setup("DossierPage");
  s.render();
  await settle();
  const tree = s.render(),
    visible = text(tree);
  assert.ok(visible.includes("Nhà máy A"));
  assert.ok(visible.includes("Nguồn dữ liệu tạm thời không phản hồi"));
  assert.ok(visible.includes("Ngày vận hành"));
  assert.equal(visible.includes("commissionedDate"), false);
  assert.equal(
    nodes(
      tree,
      (n) => n.type === "attachments" && n.props.kind === "WORK_ORDER",
    ).length,
    0,
  );
  assert.equal(visible.includes("(JSON)"), false);
});
test("equipment tabs separate services from coverage and omit blank optional specifications", async () => {
  const s = setup("DossierPage", {
    ...dossier,
    equipment: { ...dossier.equipment, technicalSpecifications: {} },
    profileCompleteness: { missingFields: ["technicalSpecifications"] },
  });
  s.render();
  await settle();
  const [sections] = nodes(s.render(), n => n.type === "sections");
  assert.deepEqual(Array.from(sections.props.labels), [
    "Thông tin thiết bị", "Dịch vụ", "Bảo hành & bảo trì", "Phụ tùng", "Lịch sử",
  ]);
  const [info, service, coverage, parts, history] = sections.props.children;
  assert.doesNotMatch(text(info), /Thông số kỹ thuật|Hồ sơ còn thiếu|Hồ sơ bảo hành/);
  assert.doesNotMatch(text(info), /tình trạng vận hành|Tình trạng vận hành/);
  assert.match(text(service), /Yêu cầu dịch vụ.*Lệnh công việc/);
  assert.doesNotMatch(text(service), /Bảo trì|Hồ sơ bảo hành/);
  assert.match(text(coverage), /Hồ sơ bảo hành.*Bảo trì/);
  assert.equal(nodes(coverage, n => n.type === "applied-policy").length, 1);
  assert.equal(parts.type, "parts-history");
  assert.match(text(history), /Dòng lịch sử/);
});

test("customer dossier offers QR printing to customer admins only", async () => {
  for (const role of ["CUSTOMER_ADMIN", "CUSTOMER_USER"]) {
    const s = setup("DossierPage", dossier, "plan", {
      profile: { userType: "CUSTOMER", roles: [role] },
    });
    s.render();
    await settle();
    const qr = nodes(s.render(), (node) => node.type === "dossier-qr");
    assert.equal(qr.length, role === "CUSTOMER_ADMIN" ? 1 : 0);
    if (qr.length) assert.equal(qr[0].props.customerView, true);
  }
});
test("equipment service tables render each row once with a named action and preserve the work order context", async () => {
  const s = setup("DossierPage", {
    ...dossier,
    requests: available({ items: [{ id: "r", requestNo: "YC-01", status: "NEW" }], total: 1 }),
    workOrders: available({ items: [{ id: "w", workOrderNo: "LC-02", status: "ASSIGNED" }], total: 1 }),
  });
  s.render();
  await settle();
  const tree = s.render();
  assert.equal(nodes(tree, n => n.type === "table").length, 2);
  for (const [code, path] of [["YC-01", "/app/service-requests/r"], ["LC-02", "/app/work-orders/w?equipmentId=record"]]) {
    assert.equal(nodes(tree, n => n.type === "a" && text(n) === code).length, 1);
    const [action] = nodes(tree, n => n.type === "a" && n.props.title === "Xem chi tiết " + code);
    assert.equal(action.props["aria-label"], action.props.title);
    assert.equal(action.props.to, path);
  }
});

test("plan overview highlights the next fixed visit and returns to the filtered directory", async () => {
  const returnTo = "/app/maintenance?status=ACTIVE&page=2";
  const s = setup("MaintenanceRecordPage", dossier, "plan", {
    entry: {returnTo}, maintenance: {fixedDates:["2026-09-30","2026-12-31"], endDate:"2027-03-01"},
  });
  s.render(); await settle(); s.render(); await settle();
  const tree = s.render();
  assert.ok(nodes(tree,n=>n.props.to===returnTo).length);
  const next=nodes(tree,n=>n.props["aria-current"]==="date");
  assert.equal(next.length,1);
  assert.match(text(next),/31\/12\/2026/);
  assert.match(text(tree), /Ngày cố định.*2.*kỳ/);
  assert.doesNotMatch(text(tree), /Chưa tạo lệnh công việc|Hạn thực hiện|Đơn vị chu kỳ/);
  assert.equal(nodes(tree,n=>n.type==="policy" && n.props.planOverview).length,1);
});

test("maintenance record history filters only maintenance events, validates dates and resets pagination", async () => {
  const s = setup("MaintenanceRecordPage", dossier, "plan", {
    history: { ...emptyPage, items: [{ id: "event", eventType: "PLAN_UPDATED" }], total: 24 },
  });
  const load = async () => { s.render(); await settle(); return s.render(); };
  await load();
  let tree = await load();
  const table = nodes(tree, n => n.type === "history-table")[0];
  assert.equal(table.props.recordKind, "plan");
  assert.equal(table.props.eventLabel("PLAN_UPDATED"), "Cập nhật kế hoạch");
  const form = () => nodes(s.render(), n => n.props.className === "record-history-filters")[0];
  assert.doesNotMatch(text(form()), /QR|Đổi địa điểm/);
  nodes(tree, n => n.type === "pagination")[0].props.onChange(2);
  await load();
  const query = () => new URL(s.calls.filter(path => path.includes("/history?")).at(-1), "http://local").searchParams;
  assert.equal(query().get("page"), "2");
  nodes(form(), n => n.type === "select")[0].props.onChange({target: {value: "PLAN_UPDATED"}});
  const setDate = (index, value) => nodes(form(), n => n.type === "input")[index].props.onChange({target: {value}});
  setDate(0, "2026-12-28");
  setDate(1, "2026-12-27");
  assert.equal(nodes(form(), n => n.props.type === "submit")[0].props.disabled, true);
  form().props.onSubmit({ preventDefault() {} });
  await load();
  assert.equal(query().get("page"), "2");
  setDate(1, "2026-12-28");
  form().props.onSubmit({ preventDefault() {} });
  await load();
  assert.equal(query().get("page"), "1");
  assert.equal(query().get("eventType"), "PLAN_UPDATED");
  assert.equal(query().get("from"), "2026-12-28T00:00:00+07:00");
  assert.equal(query().get("to"), "2026-12-28T23:59:59.999+07:00");
  nodes(form(), n => n.props.children === "Xóa bộ lọc")[0].props.onClick();
  await load();
  assert.equal(query().toString(), "page=1&pageSize=20");
});

test("a plan merges generated tasks with fixed dates and opens only existing visits in place", async () => {
  const task = {
    id: "visit-1", scheduledDate: "2026-09-30", workOrderId: "wo-1",
    status: "COMPLETED", completedAt: "2026-09-30T07:00:00Z",
    completionSummary: { summary: "Đã vệ sinh" },
  };
  const s = setup("MaintenanceRecordPage", dossier, "plan", {
    maintenance: { fixedDates: ["2026-09-30", "2026-12-31", "2027-03-31"] },
    tasks: [task], task, journey: { replacements: [], workOrders: [], waitingFor: null },
    workorders: async () => ({ workOrderNo: "WO-01", status: "COMPLETED", currentTechnicianId: "tech", currentTechnicianName: "Nguyễn Văn A" }),
  });
  const load = async () => { s.render(); await settle(); return s.render(); };
  await load();
  const page = await load();
  const table = nodes(page, n => n.type === "table" && n.props["aria-label"] === "Các kỳ bảo trì")[0];
  assert.deepEqual(nodes(table, n => n.type === "time").map(n => n.props.dateTime),
    ["2026-09-30", "2026-12-31", "2027-03-31"]);
  assert.equal(nodes(table, n => n.type === "button").length, 1);
  assert.equal(s.calls.some(path => path.includes("/journey?")), false);
  nodes(table, n => n.type === "button")[0].props.onClick();
  await load();
  const dialog = nodes(await load(), n => n.type === "admin-dialog")[0];
  assert.match(dialog.props.title, /30\/09\/2026/);
  assert.match(text(dialog), /Nguyễn Văn A/);
  assert.match(text(dialog), /WO-01/);
  assert.equal(nodes(dialog, n => n.type === "policy")[0].props.record.completionSummary.summary, "Đã vệ sinh");
  nodes(dialog, n => n.props.children === "Lịch sử kỳ")[0].props.onClick();
  assert.match(text(s.render()), /Chưa có hoạt động bảo trì/);
  assert.ok(s.calls.some(path => path.startsWith("/maintenance-tasks/visit-1/journey?")));
  dialog.props.close();
  assert.equal(nodes(s.render(), n => n.type === "admin-dialog").length, 0);
});

test("a legacy task link opens the parent plan and visit without staff work orders for customers", async () => {
  const navigations = [];
  const s = setup("MaintenanceRecordPage", dossier, "task", {
    profile: { userType: "CUSTOMER", roles: ["CUSTOMER_ADMIN"] },
    task: { workOrderId: "private" },
    navigate: (...args) => navigations.push(args),
  });
  for (let i = 0; i < 3; i++) { s.render(); await settle(); }
  const tree = s.render();
  assert.ok(s.calls.includes("/maintenance-plans/plan"));
  assert.equal(nodes(tree, n => n.type === "attachments" && n.props.kind === "MAINTENANCE_RESULT")[0].props.taskId, "record");
  assert.ok(s.calls.every(path => !path.startsWith("/work-orders/")));
  assert.equal(nodes(tree, n => n.props.to?.startsWith("/app/work-orders/")).length, 0);
  const dialog = nodes(tree, n => n.type === "admin-dialog")[0];
  assert.match(dialog.props.title, /30\/09\/2026/);
  dialog.props.close();
  assert.equal(navigations[0][0], "/portal/maintenance/plan?kind=plan");
  assert.equal(navigations[0][1].replace, true);
});

test("maintenance replacement remains pending, links recorded orders and never presents provisional ID as a created order", async () => {
  const s = setup("MaintenanceRecordPage", dossier, "task");
  s.render();
  await settle();
  s.render();
  await settle();
  s.render(); await settle();
  const tree = s.render(),
    visible = text(tree);
  assert.ok(visible.includes("Đang chờ xác nhận tạo lệnh thay thế"));
  assert.equal(visible.includes("replacement-uuid"), false);
  assert.equal(visible.includes("old-order-uuid"), false);
  assert.equal(
    nodes(
      tree,
      (n) =>
        n.type === "a" && n.props.to === "/app/work-orders/replacement-uuid",
    ).length,
    0,
  );
  assert.ok(
    nodes(
      tree,
      (n) => n.type === "a" && n.props.to === "/app/work-orders/old-order-uuid",
    ).length,
  );
});
test("the order opens visit details directly without a self-link or plan navigation", async () => {
  const s = setup("OrderRecordDialog", dossier, "plan", {
    props: { kind: "maintenance", id: "visit", orderId: "source", close() {} },
    task: { workOrderId: "source" },
    journey: { plan: { name: "Bảo trì máy" }, workOrders: [], replacements: [] },
  });
  for (let i = 0; i < 3; i++) { s.render(); await settle(); }
  const tree = s.render();
  assert.equal(nodes(tree, n => n.type === "admin-dialog").length, 1);
  assert.equal(nodes(tree, n => n.props.to === "/app/work-orders/source").length, 0);
  assert.ok(s.calls.some(p => p.startsWith("/maintenance-tasks/visit/journey?")));
  assert.ok(!s.calls.some(p => p.startsWith("/maintenance-plans/")));
});
