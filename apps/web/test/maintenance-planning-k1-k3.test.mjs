import assert from "node:assert/strict";
import test from "node:test";
import { webTab, hooks, nodes, settle } from "./helpers/web-tab.mjs";

const text = (node) =>
  typeof node === "string" || typeof node === "number"
    ? String(node)
    : Array.isArray(node)
      ? node.map(text).join(" ")
      : text(node?.props?.children ?? "");

function loadPlanning(queueData, { onPreview, onCommit } = {}) {
  const h = hooks();
  const calls = [];
  const tab = webTab(async (url, init) => {
    calls.push({ url, method: init?.method ?? "GET", body: init?.body });
    if (url.includes("/planning/preview")) {
      return Response.json(onPreview ? onPreview(JSON.parse(init.body)) : { valid: true, items: [] });
    }
    if (url.includes("/planning/commit")) {
      return Response.json(onCommit ? onCommit(JSON.parse(init.body)) : { committed: 1, plans: [] });
    }
    return Response.json({ items: [], total: 0 });
  });
  tab.session.useSession = () => ({
    profile: {
      id: "mgr-1",
      tenantId: "tenant-1",
      roles: ["SERVICE_MANAGER"],
      userType: "TENANT_STAFF",
    },
  });
  const dataMod = tab.load("features/workspace/workspace-data.ts", {
    react: h.react,
    "../../api/client": tab.client,
    "../../auth/session": tab.session,
  });
  const icons = ["CalendarDays", "CheckCircle2", "Info", "Layers", "Wrench"];
  const mod = tab.load("features/workspace/MaintenancePlanningPanel.tsx", {
    react: h.react,
    "react/jsx-runtime": h.jsx,
    "react-router-dom": { Link: "a" },
    "lucide-react": Object.fromEntries(icons.map((k) => [k, k])),
    "../../api/client": tab.client,
    "../../auth/session": tab.session,
    "./service-detail-data": tab.load("features/workspace/service-detail-data.ts"),
    "./TableToolbar": { default: "toolbar" },
    "./WorkspaceUI": {
      Badge: ({ status }) => h.jsx.jsx("span", { children: String(status) }),
      DataState: ({ children }) => h.jsx.jsx("div", { children }),
      EmptyState: "empty-state",
    },
    "./workspace-data": {
      ...dataMod,
      useWorkspaceData: (area, path) => {
        if (area === "organization" && path?.startsWith("/branches")) {
          return {
            loading: false,
            data: { items: [{ id: "branch-1", code: "HCM", name: "Chi nhánh HCM" }], total: 1 },
          };
        }
        if (area === "maintenance" && path?.startsWith("/planning-queue")) {
          return { loading: false, data: queueData };
        }
        return { loading: false, data: { items: [], total: 0 } };
      },
    },
  });
  return { mod, h, calls };
}

test("K1 MaintenancePlanningPanel renders queue counts and opens builder modal", async () => {
  const sampleItem = {
    registrationId: "reg-1",
    equipmentId: "eq-1",
    assetCode: "TS-001",
    serialNumber: "SN-001",
    equipmentName: "Máy nén khí A",
    modelId: "model-1",
    modelCode: "M1",
    modelName: "Model A",
    customerId: "cust-1",
    customerName: "Công ty An Phát",
    customerSiteId: "site-1",
    customerSiteName: "Nhà máy Bình Dương",
    branchId: "branch-1",
    branchName: "Chi nhánh HCM",
    handoverPhase: "EXPECTED",
    handoverCompleted: false,
    effectiveDate: "2026-12-01",
    endDate: null,
    warrantyEndDate: null,
    maintenanceStatus: "YES",
    maintenanceCount: 2,
    fixedDates: ["2026-12-01", "2027-06-01"],
    frequencyUnit: "MONTH",
    frequencyValue: 6,
    scope: "Bảo trì 2 kỳ cố định",
    documentNo: "BB-001",
    appendix: null,
    planningState: "WAITING_PLANNING",
    planCount: 0,
    plans: [],
  };

  let committedBody = null;
  const { mod, h } = loadPlanning(
    {
      items: [sampleItem],
      total: 1,
      page: 1,
      pageSize: 20,
      counts: { waitingPlanning: 1, prepared: 0, missingCommitment: 0, active: 0 },
    },
    {
      onPreview: (body) => ({
        branchId: body.branchId,
        scheduleMode: body.scheduleMode,
        valid: true,
        items: [
          {
            equipmentId: "eq-1",
            assetCode: "TS-001",
            serialNumber: "SN-001",
            handoverCompleted: false,
            effectiveDate: "2026-12-01",
            endDate: null,
            expectedPlanStatus: "AWAITING_HANDOVER",
            occurrences: ["2026-12-01", "2027-06-01"],
            errorCode: null,
            error: null,
          },
        ],
      }),
      onCommit: (body) => {
        committedBody = body;
        return { committed: 1, plans: [{ id: "plan-1", status: "AWAITING_HANDOVER" }] };
      },
    },
  );

  let tree = h.render(mod.MaintenancePlanningPanel);
  const openBtn = nodes(tree, (n) => n.type === "button" && text(n).trim() === "Lập lịch")[0];
  assert.ok(openBtn, "Expected Lập lịch button on WAITING_PLANNING row");

  openBtn.props.onClick();
  tree = h.render(mod.MaintenancePlanningPanel);
  const modalNode = nodes(tree, (n) => n.type === mod.MaintenancePlanBuilderModal)[0];
  assert.ok(modalNode, "Opening builder sets MaintenancePlanBuilderModal with target");
  assert.equal(modalNode.props.targets.length, 1);

  // Use a separate hooks harness to render MaintenancePlanBuilderModal directly (avoiding hook slot collision)
  let committedBody2 = null;
  const builderEnv = loadPlanning(
    {
      items: [sampleItem],
      total: 1,
      page: 1,
      pageSize: 20,
      counts: { waitingPlanning: 1, prepared: 0, missingCommitment: 0, active: 0 },
    },
    {
      onPreview: (body) => ({
        branchId: body.branchId,
        scheduleMode: body.scheduleMode,
        valid: true,
        items: [
          {
            equipmentId: "eq-1",
            assetCode: "TS-001",
            serialNumber: "SN-001",
            handoverCompleted: false,
            effectiveDate: "2026-12-01",
            endDate: null,
            expectedPlanStatus: "AWAITING_HANDOVER",
            occurrences: ["2026-12-01", "2027-06-01"],
            errorCode: null,
            error: null,
          },
        ],
      }),
      onCommit: (body) => {
        committedBody2 = body;
        return { committed: 1, plans: [{ id: "plan-1", status: "AWAITING_HANDOVER" }] };
      },
    },
  );

  let committedResult = null;
  let modalTree = builderEnv.h.render(builderEnv.mod.MaintenancePlanBuilderModal, {
    targets: [sampleItem],
    onClose: () => {},
    onCommitted: (count) => {
      committedResult = count;
    },
  });
  const previewBtn = nodes(
    modalTree,
    (n) => n.type === "button" && text(n).includes("Xem trước từng serial"),
  )[0];
  assert.ok(previewBtn);

  previewBtn.props.onClick();
  await settle();
  await settle();

  modalTree = builderEnv.h.render(builderEnv.mod.MaintenancePlanBuilderModal, {
    targets: [sampleItem],
    onClose: () => {},
    onCommitted: (count) => {
      committedResult = count;
    },
  });
  assert.ok(
    nodes(modalTree, (n) => n.props?.status === "AWAITING_HANDOVER").length > 0,
    "Preview should show AWAITING_HANDOVER Badge for pre-handover equipment",
  );

  const commitBtn = nodes(
    modalTree,
    (n) => n.type === "button" && text(n).includes("Chốt lịch bảo trì"),
  )[0];
  assert.equal(commitBtn.props.disabled, false);
  commitBtn.props.onClick();
  await settle();
  await settle();

  assert.equal(committedResult, 1);
  assert.ok(committedBody2);
  assert.equal(committedBody2.branchId, "branch-1");
  assert.equal(committedBody2.scheduleMode, "FIXED_DATES");
  assert.deepEqual(committedBody2.fixedDates, ["2026-12-01", "2027-06-01"]);
  void committedBody;
});

test("MaintenancePlanningDeskQueue renders waiting items on Bàn làm việc and links to planning page", () => {
  const h = hooks();
  const calls = [];
  const tab = webTab(async () => {});
  tab.session.useSession = () => ({
    profile: {
      id: "mgr-1",
      tenantId: "tenant-1",
      roles: ["SERVICE_MANAGER"],
      userType: "TENANT_STAFF",
    },
  });
  const dataMod = tab.load("features/workspace/workspace-data.ts", {
    react: h.react,
    "../../api/client": tab.client,
    "../../auth/session": tab.session,
  });
  const icons = ["ArrowRight", "CalendarDays", "RefreshCw"];
  const { default: DeskQueue } = tab.load(
    "features/workspace/MaintenancePlanningDeskQueue.tsx",
    {
      react: h.react,
      "react/jsx-runtime": h.jsx,
      "react-router-dom": { Link: "a" },
      "lucide-react": Object.fromEntries(icons.map((k) => [k, k])),
      "../../auth/session": tab.session,
      "./request-follow-up.css": {},
      "./WorkspaceUI": {
        Badge: ({ status }) => h.jsx.jsx("span", { children: String(status) }),
        DataState: ({ children }) => h.jsx.jsx("div", { children }),
      },
      "./workspace-data": {
        ...dataMod,
        useWorkspaceData: (area, path) => {
          calls.push({ area, path });
          return {
            loading: false,
            data: {
              items: [
                {
                  registrationId: "reg-1",
                  equipmentId: "eq-1",
                  assetCode: "TS-001",
                  serialNumber: "SN-001",
                  equipmentName: "Máy nén khí A",
                  modelId: "model-1",
                  modelCode: "M1",
                  modelName: "Model A",
                  customerId: "cust-1",
                  customerName: "Công ty An Phát",
                  customerSiteId: "site-1",
                  customerSiteName: "Nhà máy Bình Dương",
                  branchId: "branch-1",
                  branchName: "Chi nhánh HCM",
                  handoverPhase: "EXPECTED",
                  handoverCompleted: false,
                  effectiveDate: "2026-12-01",
                  endDate: null,
                  warrantyEndDate: null,
                  maintenanceStatus: "YES",
                  maintenanceCount: 2,
                  fixedDates: ["2026-12-01", "2027-06-01"],
                  frequencyUnit: "MONTH",
                  frequencyValue: 6,
                  scope: "Bảo trì 2 kỳ",
                  documentNo: "BB-001",
                  appendix: null,
                  planningState: "WAITING_PLANNING",
                  planCount: 0,
                  plans: [],
                },
              ],
              total: 4,
              page: 1,
              pageSize: 5,
              counts: {
                waitingPlanning: 3,
                prepared: 1,
                missingCommitment: 0,
                active: 5,
              },
            },
          };
        },
      },
    },
  );

  const tree = h.render(DeskQueue, { revision: 0 });
  assert.equal(calls[0].area, "maintenance");
  assert.equal(calls[0].path, "/planning-queue?page=1&pageSize=5");
  assert.ok(text(tree).includes("Hàng đợi chờ lập kế hoạch bảo trì"));
  assert.ok(text(tree).includes("TS-001"));
  assert.ok(text(tree).includes("SN-001"));
  assert.ok(nodes(tree, (n) => n.props?.to === "/app/maintenance?tab=planning").length >= 1);
  assert.ok(
    nodes(tree, (n) => n.props?.to === "/app/maintenance?tab=planning&q=SN-001").length >= 1,
  );
  for (const state of [
    "WAITING_PLANNING",
    "MISSING_COMMITMENT",
    "PREPARED",
    "ACTIVE",
  ]) {
    assert.ok(
      nodes(
        tree,
        (n) =>
          n.props?.to === `/app/maintenance?tab=planning&planningState=${state}`,
      ).length >= 1,
      `Expected clickable count link for planningState=${state}`,
    );
  }
});


test('batch planning opens all serials from one lot/model and sends its group key', async () => {
  const base = { registrationId: 'reg-1', equipmentId: 'eq-1', batchCode: 'LO-01', batchGroupKey: 'group-1',
    assetCode: 'A1', serialNumber: 'S1', modelId: 'model', modelName: 'Model A', customerId: 'customer', branchId: 'branch-1',
    handoverCompleted: true, effectiveDate: '2026-01-01', maintenanceStatus: 'YES', maintenanceCount: 2,
    fixedDates: ['2026-07-01', '2027-01-01'], frequencyUnit: 'MONTH', frequencyValue: 6, planningState: 'WAITING_PLANNING', plans: [] };
  const first = [base, { ...base, equipmentId: 'eq-2', registrationId: 'reg-2', serialNumber: 'S2' }];
  const second = [{ ...base, batchCode: 'LO-02', batchGroupKey: 'group-2', equipmentId: 'eq-3', registrationId: 'reg-3', maintenanceCount: 4 }];
  const data = { items: [...first, ...second], total: 3, groupTotal: 2, groups: [
    { key: 'group-1', batchCode: 'LO-01', modelName: 'Model A', customerId: 'customer', count: 2, items: first },
    { key: 'group-2', batchCode: 'LO-02', modelName: 'Model A', customerId: 'customer', count: 1, items: second },
  ] };
  const env = loadPlanning(data);
  let tree = env.h.render(env.mod.MaintenancePlanningPanel);
  const groupNode = nodes(tree, n => typeof n.type === 'function' && n.type.name === 'BatchPlanningGroups')[0];
  const table = groupNode.type(groupNode.props);
  const buttons = nodes(table, n => n.type === 'button');
  assert.equal(buttons.length, 2);
  buttons[0].props.onClick(); tree = env.h.render(env.mod.MaintenancePlanningPanel);
  const modal = nodes(tree, n => n.type === env.mod.MaintenancePlanBuilderModal)[0];
  assert.deepEqual(Array.from(modal.props.targets, row => row.equipmentId), ['eq-1', 'eq-2']);
  const builder = loadPlanning(data);
  const props = { targets: first, onClose() {}, onCommitted() {} };
  const form = builder.h.render(builder.mod.MaintenancePlanBuilderModal, props);
  nodes(form, n => n.type === 'button' && text(n).includes('Xem trước từng serial'))[0].props.onClick();
  await settle(); await settle();
  const request = builder.calls.find(call => call.url.includes('/planning/preview'));
  assert.ok(request); const payload = JSON.parse(request.body);
  assert.equal(payload.useImportedSchedule, true); assert.equal(payload.batchGroupKey, 'group-1');
  assert.equal(payload.items.length, 2);
});
