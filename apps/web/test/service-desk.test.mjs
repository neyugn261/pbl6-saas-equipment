import test from "node:test";
import assert from "node:assert/strict";
import { webTab, hooks, nodes, settle } from "./helpers/web-tab.mjs";
const text = (n) =>
  Array.isArray(n)
    ? n.map(text).join("")
    : n && typeof n === "object"
      ? text(n.props?.children)
      : String(n ?? "");

test("inventory desk prioritizes pending work and opens the matching assigned-warehouse lists", () => {
  const h = hooks();
  const tab = webTab();
  const warehouse = { id: "warehouse-1", code: "KHO-01", name: "Kho phụ tùng" };
  const counts = { openRequests: 0, openReturns: 3, supportToFollow: 4, pendingApprovals: 0, pendingDispatches: 1, incomingTransfers: 2, waitingTransfers: 1,
    lowStockParts: 0, quarantinedParts: 1 };
  const part = { id: "stock-1", partId: "part-1", quantityAvailable: "0", minQuantity: "0",
    quantityQuarantined: "1", part: { name: "Bo mạch", sku: "BM-01", unit: "cái" } };
  let params = new URLSearchParams();
  let assigned = true;
  const reads = [];
  const navigation = tab.load("features/workspace/DeskNavigation.tsx", {
    "react/jsx-runtime": h.jsx,
    "react-router-dom": { Link: "a" },
    "lucide-react": { ArrowRight: "arrow" },
  });
  const jsx = (type, props) => type === navigation.DeskNavigation || type === navigation.DeskRow ? type(props) : { type, props };
  const { default: InventoryDesk } = tab.load("features/workspace/InventoryStaffDashboard.tsx", {
    "../../components/Badges": { StatusBadge: "badge" },
    react: h.react,
    "react/jsx-runtime": { ...h.jsx, jsx, jsxs: jsx },
    "react-router-dom": { Link: "a", useSearchParams: () => [params, (next) => { params = new URLSearchParams(next); }] },
    "lucide-react": { ArrowRight: "arrow" },
    "../../components/PageTitle": { PageTitle: "page-title" },
    "../../routes/registration-shared": { DirectoryPagination: "pagination" },
    "./DeskNavigation": navigation,
    "./ServiceDetailUI": { ServiceCard: "card" },
    "./WorkspaceUI": { DataState: "data-state", EmptyState: "empty-state" },
    "./service-desk.css": {},
    "./ui-values": { quantityText: String },
    "./workspace-data": { useWorkspaceData: (_area, path) => {
      if (!path) return { loading: false };
      const [endpoint, query] = path.split("?");
      const filter = new URLSearchParams(query);
      reads.push({ endpoint, filter });
      const data = {
        "/warehouses": { items: assigned ? [warehouse] : [] },
        "/warehouses/warehouse-1/desk": counts,
        "/warehouses/warehouse-1/restocks/open": [
          { id: "r1", code: "DXBS-1", status: "WAITING", lines: [{}, {}] },
          { id: "r2", code: "DXBS-2", status: "RETURNED", lines: [{}] },
          { id: "r3", code: "DXBS-3", status: "WAITING", hasReceipt: true, lines: [{}] },
        ],
        "/part-requests": { items: [], total: 0 },
        "/return-requests": { items: [{ id: "return-1", requestNo: "PT-01", reason: "Trả phần dư", workOrderNo: "WO-474" }], total: 3 },
        "/warehouse-support-documents": filter.get("queue") === "incoming"
          ? { items: [{ id: "transfer-1", documentNo: "LK-01", lines: [{ destination: warehouse }] }], total: 1 }
          : { items: [], total: 0 },
        "/stocks": { items: [part], total: 1 },
      }[endpoint];
      return { loading: false, data };
    } },
  });
  let tree = h.render(InventoryDesk);
  const metrics = nodes(tree, (n) => n.props.className === "service-desk-metric");
  const navigationTabs = nodes(tree, (n) => n.props.className === "service-desk-tabs")[0];
  assert.equal(nodes(tree, (n) => n.type === "page-title")[0].props.title, "Bàn làm việc");
  assert.deepEqual(metrics.map((n) => n.props.to), nodes(navigationTabs, (n) => n.type === "a").map((n) => n.props.to));
  assert.deepEqual(metrics.map((n) => nodes(n, (child) => child.type === "strong")[0].props.children), [3, 4, 1, 3]);
  assert.equal(reads.at(-1).endpoint, "/return-requests");
  assert.equal(reads.at(-1).filter.get("status"), "OPEN");
  assert.ok(nodes(tree, (n) => n.props.to === "/app/inventory/requests/return-requests/return-1?kind=return&status=OPEN").length);

  const requestRow = nodes(tree, n => n.props.className === 'desk-row')[0];
  assert.match(text(requestRow), /PT-01.*WO-474.*Trả phần dư/);
  assert.equal(requestRow.props.state.inventoryDeskPage, 1);
  params = new URLSearchParams("tab=stock&queue=low");
  tree = h.render(InventoryDesk);
  const stockRow = nodes(tree, n => n.props.className === 'desk-row')[0];
  assert.equal(nodes(stockRow, n => n.type === 'input').length, 0);
  assert.equal(nodes(tree, n => n.props.type === 'checkbox').length, 1);
  params = new URLSearchParams("tab=support&page=2");
  tree = h.render(InventoryDesk);
  assert.match(text(tree), /Trang này không còn mục cần xử lý/);
  const filter = () => nodes(tree, n => n.type === "select")[0];
  assert.equal(filter().props.value, "dispatch");
  assert.deepEqual(nodes(filter(), n => n.type === "option").map(text), [
    "Chờ duyệt (0)", "Chờ xuất kho (1)", "Chờ nhận hàng (2)", "Đang chờ kho khác (1)",
  ]);
  for (const queue of ["approval", "dispatch", "waiting", "incoming"]) {
    filter().props.onChange({ target: { value: queue } });
    tree = h.render(InventoryDesk);
    assert.equal(filter().props.value, queue);
    assert.equal(reads.at(-1).filter.get("queue"), queue);
    assert.equal(reads.at(-1).filter.get("page"), "1");
  }
  assert.equal(reads.at(-1).filter.get("warehouseId"), warehouse.id);
  assert.equal(reads.at(-1).filter.get("queue"), "incoming");
  assert.equal(reads.at(-1).filter.get("page"), "1");
  assert.ok(nodes(tree, (n) => n.props.to === "/app/inventory/warehouses/warehouse-1?tab=support&supportQueue=incoming&documentId=transfer-1").length);

  params = new URLSearchParams("tab=stock");
  tree = h.render(InventoryDesk);
  assert.equal(reads.at(-1).filter.get("quarantined"), "true");
  assert.ok(nodes(tree, (n) => n.props.to === "/app/inventory/warehouses/warehouse-1?tab=quarantine&partId=part-1").length);

  assert.equal(metrics[3].props.to, "/dashboard?tab=restock");
  params = new URLSearchParams("tab=restock");
  reads.length = 0;
  tree = h.render(InventoryDesk);
  assert.equal(filter().props.value, "returned");
  assert.deepEqual(nodes(filter(), n => n.type === "option").map(text), [
    "Cần sửa (1)", "Đã nhập kho (1)", "Chờ phụ tùng (1)", "Nháp (0)", "Chờ duyệt (0)",
  ]);
  assert.ok(nodes(tree, n => n.props.to === "/app/inventory/warehouses/warehouse-1?tab=restock&code=DXBS-2").length);
  assert.ok(!reads.some(r => r.endpoint === "/stocks"));
  filter().props.onChange({target:{value:"waiting"}});
  tree = h.render(InventoryDesk);
  assert.ok(nodes(tree, n => n.props.to === "/app/inventory/warehouses/warehouse-1?tab=restock&code=DXBS-1").length);
  assert.equal(nodes(tree,n=>n.type==="badge")[0].props.status,"WAITING");
  filter().props.onChange({target:{value:"received"}});
  tree = h.render(InventoryDesk);
  assert.equal(nodes(tree,n=>n.type==="badge")[0].props.label,"Đã nhập kho");
  assert.ok(nodes(tree,n=>n.props.to?.endsWith("&code=DXBS-3")).length);

  params = new URLSearchParams("desk=inventory&tab=parts&queue=return");
  tree = h.render(InventoryDesk, {admin:true, branchId:"b"});
  assert.ok(nodes(tree,n=>n.type==="a" && n.props.to.includes("warehouseId=warehouse-1&branchId=b")).length);
  tree = h.render(InventoryDesk, {admin:true});
  assert.equal(reads.at(-1).filter.get("warehouseId"), warehouse.id);
  assert.equal(nodes(tree,n=>n.props.className==="service-desk-metric")[2].props.to,
    "/dashboard?tab=stock&desk=inventory&warehouseId=warehouse-1");
  assert.equal(nodes(tree,n=>n.props["aria-label"]==="Kho").length,1);
  assigned = false;
  reads.length = 0;
  tree = h.render(InventoryDesk);
  assert.equal(nodes(tree, (n) => n.type === "empty-state")[0].props.title, "Chưa có kho được phân công");
  assert.deepEqual(reads.map(({ endpoint }) => endpoint), ["/warehouses"]);
});

function setup(env = {}) {
  const tab = webTab(async () => {
      throw Error("Unexpected fetch");
    }, env),
    h = hooks();
  let params = new URLSearchParams("tab=model-setup"),
    role = "SERVICE_MANAGER",
    fail = false;
  const calls = [];
  const maintenance = [];
  const serviceTotals = { review: 0, accepted: 0, dispatch: 0, hold: 0, results: 0 };
  const model = {
    id: "model-1",
    name: "Model chưa có thiết bị",
    modelCode: "TV-01",
    manufacturer: "Samsung",
    category: "Tivi",
    equipmentCount: 0,
  };
  const navigation = tab.load("features/workspace/DeskNavigation.tsx", {
    "react/jsx-runtime": h.jsx,
    "react-router-dom": { Link: "a" },
    "lucide-react": { ArrowRight: "arrow" },
  });
  const queueHooks = hooks();
  const queue = tab.load("features/workspace/DeskQueue.tsx", {
    react: queueHooks.react,
    "react/jsx-runtime": queueHooks.jsx,
    "lucide-react": { ChevronRight: "chevron" },
  });
  const jsx = (type, props) => {
    if (type === navigation.DeskNavigation || type === navigation.DeskRow || type?.name === "ServicePreview") return type(props);
    if (type === queue.DeskQueue) return queueHooks.render(type, props);
    return { type, props };
  };
  const mod = tab.load("features/workspace/ServiceManagerDashboard.tsx", {
    react: h.react,
    "react/jsx-runtime": { ...h.jsx, jsx, jsxs: jsx },
    "react-router-dom": { Link: "a", useSearchParams: () => [params, next => { params = next; }] },
    "./service-request/dispatch-calendar": tab.load("features/workspace/service-request/dispatch-calendar.ts", {}, { Date: class extends Date { static now() { return Date.parse("2026-12-27T18:00:00Z"); } } }),
    "lucide-react": {
      ArrowRight: "arrow",
      RefreshCw: "refresh",
      Upload: "upload",
    },
    "../../components/PageTitle": { PageTitle: "page-title" },
    "../../components/Badges": { StatusBadge: "badge", PriorityBadge: "priority" },
    "../../auth/session": {
      useSession: () => ({ profile: { roles: [role] } }),
    },
    "../../routes/registration-shared": { DirectoryPagination: "pagination" },
    "../../routes/DemoPackageButton": { DemoPackageButton: "demo-packages" },
    "./DeskNavigation": navigation,
    "./DeskQueue": queue,
    "./service-detail-data": { serviceLabels: {} },
    "./ServiceDetailUI": { ServiceCard: "card" },
    "./TableToolbar": { default: "toolbar" },
    "./WorkspaceUI": { DataState: "data-state", RelatedName: "related-name" },
    "./service-desk.css": {},
    "./workspace-data": {
      value: (v, f) => v ?? f,
      asRow: (v) => v ?? {},
      statusNames: {},
      formatDate: String,
      useWorkspaceData: (area, path) => {
        calls.push({ area, path });
        if (!path) return { loading: false };
        if (fail) return { loading: false, error: "Chưa tải được dữ liệu" };
        return {
          loading: false,
          data: path.includes("type=MAINTENANCE") ? { items: maintenance, total: maintenance.length } : path.includes("/setup-queue")
            ? { items: [model, { ...model, id: "model-2", name: "Máy điều hòa", equipmentCount: 5 }], total: 2 }
            : path.includes("/planning-queue")
              ? {
                  items: [],
                  total: 10,
                  groupTotal: 2,
                  groups: [
                    {
                      key: "group",
                      batchCode: "LO-01",
                      modelName: "Tivi",
                      count: 10,
                      items: [{ customerName: "Khách A" }],
                    },
                  ],
                }
              : {
                  items: path.startsWith("/service-requests?status=NEW") && path.includes("pageSize=20")
                    ? [
                      { id: "sr-1", requestNo: "SR-001", title: "Máy không khởi động", status: "NEW", priority: "HIGH" },
                      { id: "sr-2", requestNo: "SR-002", title: "Mất kết nối", status: "REVIEWING", description: "Lỗi mạng sau khi khởi động" },
                    ] : [],
                  total: path.includes("status=ON_HOLD")
                    ? serviceTotals.hold
                    : path.includes("status=CREATED")
                      ? serviceTotals.dispatch
                      : path.includes("status=RESOLVED")
                        ? serviceTotals.results
                        : path.includes("status=ACCEPTED")
                          ? serviceTotals.accepted
                          : serviceTotals.review,
                },
        };
      },
    },
  });
  return {
    h,
    mod,
    calls,
    model,
    serviceTotals,
    maintenance,
    render: () => h.render(mod.default),
    models: () => h.render(mod.ModelSetupQueue, { revision: 0, refresh() {} }),
    services: (component) => h.render(component.type, component.props),
    setTab: (v) => {
      params = new URLSearchParams({ tab: v });
    },
    setRole: (v) => {
      role = v;
    },
    fail: () => {
      fail = true;
    },
  };
}
test("model queue offers demo packages only to dev service managers and refreshes after creation", () => {
  const env = { DEV: false };
  const f = setup(env);
  let refreshed = 0;
  const button = () => {
    const card = f.h.render(f.mod.ModelSetupQueue, {
      revision: 0, refresh: () => refreshed++,
    });
    return nodes(card.props.actions, (n) => n.type === "demo-packages")[0];
  };
  assert.equal(button(), undefined);
  env.DEV = true;
  button().props.onCreated();
  assert.equal(refreshed, 1);
  f.setRole("TENANT_ADMIN");
  assert.equal(button(), undefined);
});

test("dashboard notification deep link selects model setup and avoids the legacy decision desk", () => {
  const f = setup(),
    tree = f.render();
  assert.equal(
    nodes(tree, (n) => n.type === "page-title")[0].props.title,
    "Bàn làm việc",
  );
  assert.ok(nodes(tree, (n) => n.type === f.mod.ModelSetupQueue).length);
  assert.equal(
    nodes(
      tree,
      (n) => n.type === "a" && n.props.to === "/app/equipment?import=1",
    ).length,
    0,
  );
  assert.equal(
    nodes(tree, (n) => n.type === "button" && text(n) === "Làm mới").length,
    1,
  );
  assert.equal(
    nodes(tree, (n) => n.props.className === "service-desk-shortcuts").length,
    0,
  );
  const metrics = nodes(
    tree,
    (n) => n.props.className === "service-desk-metric",
  );
  assert.equal(nodes(tree, (n) => n.props.className === "service-desk-tabs").length, 1);
  assert.deepEqual(
    metrics.map((n) => n.props.to),
    ["/dashboard?tab=model-setup", "/dashboard?tab=services", "/dashboard?tab=coordination", "/dashboard?tab=maintenance-due", "/dashboard?tab=planning"],
  );
  assert.equal(metrics[0].props["aria-current"], "page");
  assert.deepEqual(
    metrics.map(
      (n) => nodes(n, (child) => child.type === "strong")[0].props.children,
    ),
    [2, 0, 0, 0, 2],
  );
  assert.equal(metrics[0].props["data-pending"], "true");
  assert.equal(metrics[1].props["data-pending"], undefined);
  assert.ok(text(metrics[1]).includes("Không còn việc chờ"));
  assert.equal(text(tree).includes("Bàn giao chờ khách xác nhận"), false);
  assert.equal(text(tree).includes("Xử lý lần lượt từng mục"), false);
  assert.equal(
    nodes(tree, (n) => n.props.className === "service-desk-metric").at(-1).props
      .children[1].props.children,
    2,
  );
});

test("new-model notifications resolve to the setup tab and never expose the staff desk to customers", async () => {
  for (const customer of [false, true]) {
    const h = hooks(),
      tab = webTab(async () =>
        Response.json({
          items: [
            {
              id: "notice",
              title: "Đã thêm lô model mới",
              body: "Thêm gói bảo trì cho 2 model.",
              resourceType: "MODEL_CATALOGUE",
              resourceId: "11111111-1111-4111-8111-111111111111",
              createdAt: "2026-12-12T00:00:00Z",
              readAt: null,
            },
          ],
          total: 1,
        }),
      );
    tab.session.useSession = () => ({
      profile: {
        userType: customer ? "CUSTOMER" : "TENANT_STAFF",
        roles: [customer ? "CUSTOMER_USER" : "SERVICE_MANAGER"],
      },
    });
    const mod = tab.load("features/notifications/NotificationInbox.tsx", {
      react: { ...h.react, useCallback: (callback) => callback },
      "react/jsx-runtime": h.jsx,
      "lucide-react": { Bell: "bell", ArrowRight: "arrow" },
      "react-router-dom": { Link: "a", useLocation: () => ({ key: "page" }) },
      "../../api/client": tab.client,
      "../../api/platform-cache": tab.platformCache,
      "../../auth/session": tab.session,
      "../../display-names": tab.load("display-names.ts"),
      "../workspace/workspace-data": {
        formatDate: String,
        useWorkspaceData: () => ({}),
      },
      "../workspace/WorkspaceUI": {
        PageHeading: "heading",
        Pagination: "pagination",
      },
      "./platform-notifications": {},
      "./notifications.css": {},
    });
    h.render(mod.NotificationInbox);
    await settle();
    const tree = h.render(mod.NotificationInbox);
    const links = nodes(
      tree,
      (n) => n.props.path === "/dashboard?tab=model-setup",
    );
    assert.equal(links.length, customer ? 0 : 1);
    h.unmount();
  }
});
test("model setup supports zero devices, scoped search/pagination and returns to the desk after configuring a model", () => {
  const f = setup();
  let tree = f.models();
  const items = () => nodes(tree, n => n.props.className === "desk-row");
  assert.equal(nodes(tree, n => n.type === "table").length, 0);
  assert.match(text(items()[0]), /0 thiết bị/);
  assert.match(items()[0].props.to, /modelId=model-1&from=desk/);
  assert.equal(items()[0].props.title, "Cấu hình gói bảo trì");
  assert.match(text(items()[1]), /Máy điều hòa.*5 thiết bị/);
  assert.match(items()[1].props.to, /modelId=model-2&from=desk/);
  nodes(tree, (n) => n.type === "pagination")[0].props.onChange(2);
  f.models();
  assert.ok(f.calls.at(-1).path.includes("page=2"));
  nodes(
    f.models(),
    (n) => typeof n.props.onQuery === "function",
  )[0].props.onQuery("Tivi");
  f.models();
  assert.ok(f.calls.at(-1).path.includes("q=Tivi&page=1"));
  f.setRole("TENANT_ADMIN");
  tree = f.models();
  assert.ok(
    nodes(tree, (n) => n.type === "a" && n.props.title === "Xem model")
      .length,
  );
  assert.equal(
    nodes(
      tree,
      (n) => n.type === "a" && n.props.title === "Cấu hình gói bảo trì",
    ).length,
    0,
  );
});
test("service queue lists requests and opens their current workflow", () => {
  const f = setup();
  Object.assign(f.serviceTotals, { review: 2, accepted: 4, results: 1 });
  f.setTab("services");
  const component = nodes(f.render(), (n) => n.type?.name === "ServiceQueue")[0];
  let tree = f.services(component);
  assert.deepEqual(nodes(tree, (n) => n.type === "option").map(text), [
    "Yêu cầu cần tiếp nhận (2)",
    "Lệnh chờ phân công (0)",
    "Công việc tạm dừng (0)",
    "Kết quả chờ xác nhận (1)",
  ]);
  assert.match(text(tree), /Máy không khởi động/);
  assert.match(text(tree), /Mất kết nối/);
  const action = nodes(tree, (n) => n.type === "a" && n.props.to === "/app/service-requests/sr-2")[0];
  assert.equal(action.props.className, "desk-row");
  assert.match(text(action), /Mất kết nối/);
  assert.equal(nodes(action, n => n.type === "badge").length, 1);
  assert.equal(action.props.to, "/app/service-requests/sr-2");
  assert.equal(action.props.state.returnTo, "/app/dashboard?tab=services");
  nodes(tree, (n) => n.type === "select")[0].props.onChange({ target: { value: "dispatch" } });
  tree = f.services(component);
  assert.match(f.calls.at(-1).path, /work-orders\?status=CREATED/);
  assert.match(text(tree), /Không có hồ sơ trong nhóm này/);

  f.fail();
  const failedQueue = nodes(f.render(), (n) => n.type?.name === "ServiceQueue")[0];
  tree = f.services(failedQueue);
  assert.ok(nodes(tree, (n) => n.type === "option").every((option) => text(option).endsWith("(—)")));
});

test("maintenance due uses the Vietnam day, opens a work order and keeps filters on return", () => {
  const f = setup();
  f.setTab("maintenance-due");
  f.maintenance.push(
    { id: "wo1", workOrderNo: "WO-1", title: "Bảo trì điều hòa SA-003", status: "CREATED", scheduledStart: "2026-12-27T17:00:00Z" },
    { id: "wo2", workOrderNo: "WO-2", title: "Bảo trì tủ lạnh MB-001", status: "ASSIGNED", currentAssignment: { technicianEmployeeCode: "KT003" } },
  );
  const dashboard = f.render();
  const metric = nodes(dashboard, n => n.props.className === "service-desk-metric" && n.props.to.endsWith("tab=maintenance-due"))[0];
  assert.match(text(metric), /Đến hạn bảo trì2/);
  const component = nodes(dashboard, n => n.type?.name === "MaintenanceDueQueue")[0];
  const query = () => new URLSearchParams(f.calls.at(-1).path.split("?")[1]);
  let tree = f.services(component);
  assert.equal(query().get("scheduledTo"), "2026-12-28T23:59:59.999+07:00");
  assert.equal(query().get("type"), "MAINTENANCE");
  assert.equal(query().get("status"), "CREATED,ASSIGNED,ACCEPTED,TRAVELLING,IN_PROGRESS,ON_HOLD");
  assert.equal(query().get("sort"), "scheduledStart");
  assert.match(text(tree), /SA-003.*Phân công kỹ thuật viên.*MB-001.*KT003/);
  nodes(tree, n => n.type === "select")[0].props.onChange({ target: {value: "CREATED"} });
  f.maintenance.pop();
  tree = f.services(component);
  assert.equal(query().get("status"), "CREATED");
  const row = nodes(tree, n => n.props.className === "desk-row")[0];
  assert.equal(row.props.to, "/app/work-orders/wo1");
  assert.equal(row.props.state.returnTo, "/app/dashboard?tab=maintenance-due&dueStatus=CREATED");
  assert.match(tree.props.actions.props.to, /view=list&type=MAINTENANCE&status=CREATED&scheduledTo=/);
  const scoped = f.h.render(f.mod.default, { branchId: "dn" });
  tree = f.services(nodes(scoped, n => n.type?.name === "MaintenanceDueQueue")[0]);
  assert.equal(query().get("branchId"), "dn");
  assert.match(tree.props.actions.props.to, /branchId=dn/);
  assert.doesNotMatch(text(tree), /Phân công kỹ thuật viên/);
});

test("planning summary counts actual groups and load failures are not displayed as zero", () => {
  const f = setup();
  Object.assign(f.serviceTotals, {
    review: 3,
    dispatch: 2,
    hold: 1,
    results: 4,
  });
  f.setTab("planning");
  let tree = f.render();
  const serviceMetric = nodes(
    tree,
    (n) => n.props.className === "service-desk-metric",
  )[1];
  assert.equal(
    nodes(serviceMetric, (n) => n.type === "strong")[0].props.children,
    10,
  );
  assert.ok(text(tree).includes("LO-01"));
  assert.ok(
    nodes(tree, (n) => n.type === "a" && n.props.className === "desk-row" && n.props.to.includes("q=LO-01")).length,
  );
  f.fail();
  tree = f.render();
  assert.ok(
    nodes(tree, (n) => n.props.className === "service-desk-metric").every(
      (card) =>
        nodes(card, (n) => n.type === "strong")[0].props.children === "—",
    ),
  );
  const panel = nodes(tree, (n) => n.type === "data-state")[0];
  assert.equal(panel.props.error, "Chưa tải được dữ liệu");
});

function rowFixture() {
  const tab = webTab(), h = hooks()
  const navigation = tab.load('features/workspace/DeskNavigation.tsx', {
    'react/jsx-runtime': h.jsx, 'react-router-dom': {Link:'a'}, 'lucide-react': {ChevronRight:'chevron'},
  })
  const jsx = (type,props) => type === navigation.DeskRow ? type(props) : {type,props}
  const mocks = {
    react:h.react, 'react/jsx-runtime':{...h.jsx,jsx,jsxs:jsx}, 'lucide-react':{},
    'react-router-dom':{Link:'a',useSearchParams:()=>[new URLSearchParams()]},
    '../../components/PageTitle':{}, '../../routes/registration-shared':{}, './ServiceDetailUI':{},
    './WorkspaceUI':{Badge:'badge'}, './DeskNavigation':navigation,
  }
  return {tab,h,navigation,mocks}
}

test('tenant subscription shows limits, copies the tenant summary and follows upgrade status', async () => {
  const tab = webTab(), h = hooks()
  const usage = {
    tenant: {code:'MP', name:'Minh Phát'},
    current: {planName:'Basic', endsExclusive:'2027-01-01', equipmentLimit:500, userLimit:10, branchLimit:1},
    equipment:12, users:{total:12}, branches:2,
  }
  const value = {usage, eligible:true, pending:null, reached:['users','branches'], asOf:'2026-12-28'}
  let copied
  const clipboard = {writeText: async data=>{copied=data}}
  const {TenantSubscriptionDesk} = tab.load('features/platform/SubscriptionUpgrade.tsx', {
    react:h.react, 'react/jsx-runtime':h.jsx, 'lucide-react':{}, 'react-router-dom':{Link:'a'},
    '../../components/Badges':{}, '../../api/client':{}, '../../auth/session':{},
    '../../routes/administration-ui':{}, '../../routes/administration-form':{},
    '../workspace/ServiceDetailUI':{}, './subscription-upgrade.css':{}, '../../routes/registration-shared':{},
    './platform-data':tab.load('features/platform/platform-data.ts'),
    '../../routes/registration-data':{useDirectory:(area,path)=>{
      assert.equal(area,'organization')
      assert.equal(path,'/subscription')
      return {value}
    }},
  }, {navigator:{clipboard}})
  const render = () => h.render(TenantSubscriptionDesk,{revision:0,retry(){}})
  const tree = render()
  const cards = nodes(tree, n=>n.type?.name==='UsageCards')[0]
  const meters = nodes(cards.type(cards.props), n=>n.props.role==='progressbar')
  assert.deepEqual(meters.map(n=>n.props['aria-valuenow']),[2,100,100])
  assert.match(text(tree),/Đề xuất nâng cấp/)
  assert.equal(nodes(tree,n=>n.type==='a')[0].props.to,'/app/subscription')
  await nodes(tree,n=>n.type==='button')[0].props.onClick()
  assert.match(copied,/Minh Phát \(MP\).*31\/12\/2026/)
  assert.match(copied,/Tài khoản nội bộ: 12 \/ 10/)
  clipboard.writeText = async () => { throw new Error('Permission denied') }
  await nodes(render(),n=>n.type==='button')[0].props.onClick()
  assert.equal(nodes(render(),n=>n.type==='textarea')[0].props.value,copied)
  value.pending={status:'PROCESSING',snapshot:{target:{name:'Standard'}}}
  value.eligible=false
  assert.match(text(render()),/Standard.*Đang trao đổi.*Theo dõi đề xuất/)
  value.pending=null
  usage.current=null
  assert.match(text(render()),/Chưa có gói đang hiệu lực/)
})

test('tenant admin manages outstanding invitations and restocks without fetching unallocated cases', () => {
  const tab = webTab(), h = hooks()
  let params = new URLSearchParams('page=2')
  const paths = []
  const {default:Overview} = tab.load('features/workspace/TenantOverview.tsx', {
    react:h.react, 'react/jsx-runtime':h.jsx, 'lucide-react':{},
    'react-router-dom':{Link:'a',useSearchParams:()=>[params, next => { params = new URLSearchParams(next) }]},
    './WorkspaceUI':{Badge:'badge'}, './customer-dashboard.css':{},
    '../../routes/StaffInvitations':{StaffInvitationDialog:'staff-invitation'},
    '../../routes/TenantProvisioning':{InvitationState:'invitation-state'},
    '../platform/SubscriptionUpgrade':{TenantSubscriptionDesk:'subscription'},
    '../../components/PageTitle':{PageTitle:'title'},
    '../../routes/registration-data':{useDirectory:(_,path)=>{
      if (!path) return {value:null}
      paths.push(path)
      if (path==='/restocks/pending') return {value:[{code:'K1',warehouseId:'k',warehouse:{name:'Kho A'}}]}
      if (path.includes('invitation=EXPIRED')) return {value:{items:[{id:'u2',fullName:'Mai',email:'mai@example.test'}],total:1}}
      return {value:{items:[{id:'u1',fullName:'Lê An',email:'test@example.test'}],total:6}}
    }},
  })
  const initial = h.render(Overview)
  const links = nodes(initial,n=>n.type==='a').map(n=>n.props.to)
  assert.ok(!links.includes('/app/organization/service-branches'))
  assert.equal(nodes(initial,n=>n.type==='subscription').length,1)
  assert.ok(links.includes('/app/organization/users'))
  assert.ok(links.includes('/app/organization/company'))
  assert.equal(paths.length,2)
  assert.ok(paths[0].startsWith('/users/staff-invitations?status=INVITED&'))
  assert.equal(paths[1],'/restocks/pending')
  assert.equal(nodes(h.render(Overview), n=>n.props['aria-controls']==='tenant-list').length,2)
  const choose = i => nodes(h.render(Overview), n=>n.props['aria-controls']==='tenant-list')[i].props.onClick()
  choose(0)
  assert.equal(params.has('page'),false)
  const invitations = h.render(Overview)
  assert.doesNotMatch(text(invitations),/Quản lý lời mời/)
  assert.deepEqual(nodes(invitations,n=>n.type==='option').map(n=>n.props.value),['','VALID','EXPIRED','FAILED'])
  nodes(invitations,n=>n.type==='button' && text(n)==='Sau')[0].props.onClick()
  assert.equal(params.get('page'),'2')
  nodes(h.render(Overview),n=>n.type==='select')[0].props.onChange({target:{value:'EXPIRED'}})
  assert.equal(params.has('page'),false)
  const filtered=h.render(Overview)
  assert.ok(paths.some(p=>p.includes('page=1&invitation=EXPIRED')))
  assert.match(text(nodes(filtered,n=>n.props['aria-controls']==='tenant-list')[0]),/6/)
  nodes(filtered,n=>n.props['aria-haspopup']==='dialog')[0].props.onClick()
  const dialog=nodes(h.render(Overview),n=>n.type==='staff-invitation')[0]
  assert.equal(dialog.props.account.id,'u2')
  dialog.props.done('resent')
  assert.match(text(h.render(Overview)),/Đã xếp hàng gửi lời mời mới đến mai@example.test/)
  assert.equal(params.get('invitation'),'EXPIRED')
  choose(1)
  const stock = h.render(Overview)
  assert.equal(nodes(stock,n=>n.props.className==='cd-row')[0].props.to,'/app/inventory/warehouses/k?tab=restock')
})

test('invitation dialog resends only to the selected employee and requires confirmation to revoke', async () => {
  const tab=webTab(), h=hooks(), calls=[], results=[]
  const {StaffInvitationDialog}=tab.load('routes/StaffInvitations.tsx',{
    '../features/workspace/role-workspace':tab.load('features/workspace/role-workspace.ts'),
    react:h.react, 'react/jsx-runtime':h.jsx,'lucide-react':{},
    '../api/client':{api:{identity:async (path,options)=>calls.push([path,options.method])}},
    '../components/Badges':{}, './registration-shared':{}, './registration-data':{},
    './administration-ui':{AdminDialog:'dialog',AccountIdentity:'identity',Feedback:'feedback'},
    './administration-form':{useMutation:()=>({busy:false,run:task=>task()})},
    './TenantProvisioning':{CancelInvitationDialog:'confirm',InvitationState:'status',InvitationDelivery:'delivery'},
  }, { setInterval: () => 1, clearInterval() {} })
  const account={id:'u2',invitation:{createdAt:'2025-01-01T00:00:00Z'},email:'mai@example.test',fullName:'Mai',status:'INVITED'}
  const render=()=>h.render(StaffInvitationDialog,{account,done:action=>results.push(action),close(){}})
  const click=label=>nodes(render(),n=>n.type==='button' && text(n)===label)[0].props.onClick()
  click('Thu hồi')
  const confirm=render()
  assert.equal(confirm.type,'confirm')
  assert.equal(confirm.props.area,'organization')
  assert.equal(confirm.props.path,'/staff-invitations/u2')
  assert.equal(confirm.props.admin.id,'u2')
  confirm.props.close()
  assert.equal(results.length,0)
  click('Mời lại')
  await settle()
  assert.deepEqual(calls,[['/users/staff-invitations/u2/resend','POST']])
  assert.deepEqual(results,['resent'])
  click('Thu hồi')
  render().props.onRemoved()
  assert.deepEqual(results,['resent','revoked'])
})

test('branch desks require a valid active branch and reset warehouse on switch', () => {
  const tab=webTab(), h=hooks()
  let params=new URLSearchParams('desk=branches')
  const {default:Desk}=tab.load('features/workspace/BranchDesk.tsx',{
    react:h.react,'react/jsx-runtime':h.jsx,'lucide-react':{},
    'react-router-dom':{Link:'a',useSearchParams:()=>[params,next=>{params=new URLSearchParams(next)}]},
    '../reports/useBranches':{useBranches:()=>({items:[{id:'a',name:'A'},{id:'b',name:'B'},{id:'c',status:'INACTIVE'}]})},
    '../../routes/registration-data':{},'./TenantActivity':{},
    './ServiceManagerDashboard':{__esModule:true,default:'manager'},
    './InventoryStaffDashboard':{__esModule:true,default:'inventory'},
    './OperationsDesk':{__esModule:true,default:'operations'},
  })
  const render=()=>h.render(Desk,{roles:['TENANT_ADMIN']})
  for(const id of ['', 'c', 'unknown']){
    if(id) params.set('branchId',id)
    assert.equal(nodes(render(),n=>n.props.branchId).length,0)
  }
  nodes(render(),n=>n.type==='button')[0].props.onClick()
  assert.equal(nodes(render(),n=>n.type==='manager')[0].props.branchId,'a')
  assert.ok(nodes(render(),n=>n.type==='a').every(n=>n.props.to.includes('branchId=a') && !n.props.to.includes('dispatcher')))
  params=new URLSearchParams('desk=inventory&warehouseId=k&page=3&branchId=a')
  nodes(render(),n=>n.type==='button')[1].props.onClick()
  assert.equal(params.toString(),'desk=inventory&branchId=b')
  assert.equal(nodes(render(),n=>n.type==='inventory')[0].props.branchId,'b')
})

test('service desk scopes counts, lists and navigation to the selected branch',()=>{
  const f=setup()
  f.setTab('services')
  const tree=f.h.render(f.mod.default,{branchId:'b'})
  const list=f.services(nodes(tree,n=>n.type?.name==='ServiceQueue')[0])
  const paths=f.calls.map(c=>c.path).filter(p=>p && !p.includes('setup-queue'))
  assert.equal(paths.length,8)
  assert.equal(paths.filter(p=>p.includes('type=MAINTENANCE')).length,1)
  assert.ok(paths.every(p=>p.includes('branchId=b')))
  assert.ok(nodes(tree,n=>n.type==='a' && n.props.to.includes('tab=planning&branchId=b')).length)
  assert.ok(nodes(list,n=>n.props.state?.returnTo?.includes('branchId=b')).length)
})

for (const desk of ['technician','dispatcher']) test(desk+' opens a work order from its entire row',()=>{
  const {tab,h,mocks}=rowFixture()
  const {default:Desk}=tab.load('features/workspace/OperationsDesk.tsx',{
    ...mocks,'./workspace-data':{value:v=>v,useWorkspaceData:()=>({data:{
      total:1,items:[{id:'w',workOrderNo:'WO1',title:'Sửa máy',status:'ASSIGNED'}],
    }})},
  })
  const row=nodes(h.render(Desk,{desk,admin:false}),n=>n.props.className==='desk-row')[0]
  assert.equal(row.props.to,'/app/work-orders/w')
  assert.match(text(row),/WO1.*Sửa máy/)
  assert.equal(nodes(row,n=>n.type==='badge').length,1)
})
