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
  const jsx = (type, props) => type === navigation.DeskNavigation ? type(props) : { type, props };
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
  assert.equal(nodes(tree, (n) => n.type === "page-title")[0].props.title, "Kho phụ tùng");
  assert.deepEqual(metrics.map((n) => n.props.to), nodes(navigationTabs, (n) => n.type === "a").map((n) => n.props.to));
  assert.deepEqual(metrics.map((n) => nodes(n, (child) => child.type === "strong")[0].props.children), [3, 4, 1, 3]);
  assert.equal(reads.at(-1).endpoint, "/return-requests");
  assert.equal(reads.at(-1).filter.get("status"), "OPEN");
  assert.ok(nodes(tree, (n) => n.props.to === "/app/inventory/requests/return-requests/return-1?kind=return&status=OPEN").length);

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
  const serviceTotals = { review: 0, dispatch: 0, hold: 0, results: 0 };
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
  const jsx = (type, props) => type === navigation.DeskNavigation
    ? type(props) : { type, props };
  const mod = tab.load("features/workspace/ServiceManagerDashboard.tsx", {
    react: h.react,
    "react/jsx-runtime": { ...h.jsx, jsx, jsxs: jsx },
    "react-router-dom": { Link: "a", useSearchParams: () => [params] },
    "lucide-react": {
      ArrowRight: "arrow",
      RefreshCw: "refresh",
      Upload: "upload",
    },
    "../../components/PageTitle": { PageTitle: "page-title" },
    "../../components/Badges": { StatusBadge: "badge" },
    "../../auth/session": {
      useSession: () => ({ profile: { roles: [role] } }),
    },
    "../../routes/registration-shared": { DirectoryPagination: "pagination" },
    "../../routes/DemoPackageButton": { DemoPackageButton: "demo-packages" },
    "./DeskNavigation": navigation,
    "./ServiceDetailUI": { ServiceCard: "card" },
    "./TableToolbar": { default: "toolbar" },
    "./WorkspaceUI": { DataState: "data-state" },
    "./service-desk.css": {},
    "./workspace-data": {
      value: (v, f) => v ?? f,
      useWorkspaceData: (area, path) => {
        calls.push({ area, path });
        if (fail) return { loading: false, error: "Chưa tải được dữ liệu" };
        return {
          loading: false,
          data: path.includes("/setup-queue")
            ? { items: [model], total: 1 }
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
                  items: [],
                  total: path.includes("status=ON_HOLD")
                    ? serviceTotals.hold
                    : path.includes("status=CREATED")
                      ? serviceTotals.dispatch
                      : path.includes("status=RESOLVED")
                        ? serviceTotals.results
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
    render: () => h.render(mod.default),
    models: () => h.render(mod.ModelSetupQueue, { revision: 0, refresh() {} }),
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
    "Quản lý dịch vụ",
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
    0,
  );
  assert.equal(
    nodes(tree, (n) => n.props.className === "service-desk-shortcuts").length,
    0,
  );
  const metrics = nodes(
    tree,
    (n) => n.props.className === "service-desk-metric",
  );
  const navigation = nodes(
    tree,
    (n) => n.props.className === "service-desk-tabs",
  )[0];
  assert.deepEqual(
    metrics.map((n) => n.props.to),
    nodes(navigation, (n) => n.type === "a").map((n) => n.props.to),
  );
  assert.deepEqual(
    metrics.map(
      (n) => nodes(n, (child) => child.type === "strong")[0].props.children,
    ),
    [1, 0, 0, 2],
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
  assert.ok(
    nodes(
      tree,
      (n) =>
        n.type === "td" &&
        n.props.className === "service-desk-number" &&
        n.props.children === 0,
    ).length,
  );
  assert.ok(
    nodes(
      tree,
      (n) => n.type === "a" && n.props.to.includes("modelId=model-1&from=desk"),
    ).length,
  );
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
    nodes(tree, (n) => n.type === "a" && n.props.children === "Xem model")
      .length,
  );
  assert.equal(
    nodes(
      tree,
      (n) => n.type === "a" && n.props.children === "Cấu hình gói bảo trì",
    ).length,
    0,
  );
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
  const serviceTab = nodes(
    nodes(tree, (n) => n.props.className === "service-desk-tabs")[0],
    (n) => n.type === "a",
  )[1];
  assert.equal(
    nodes(serviceTab, (n) => n.props.className === "service-desk-tab-count")[0]
      .props.children,
    10,
  );
  assert.ok(text(tree).includes("LO-01"));
  assert.ok(
    nodes(tree, (n) => n.type === "a" && n.props.to.includes("q=LO-01")).length,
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
