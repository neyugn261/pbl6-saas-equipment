import test from "node:test";
import assert from "node:assert/strict";
import { webTab, hooks, nodes } from "./helpers/web-tab.mjs";

test("customer services keeps request and order links scoped across separate pages", () => {
  const h = hooks();
  const reads = [];
  const requests = [{ id: "r1", requestNo: "SR-1" }];
  const orders = [
    { id: "o1", serviceRequestId: "r1", workOrderNo: "WO-1" },
    { id: "o2", serviceRequestId: "r2", workOrderNo: "WO-2" },
    { id: "o3", maintenanceTaskId: "task", workOrderNo: "WO-3" },
  ];
  const jsx = (type, props) => typeof type === "function" ? type(props) : { type, props };
  const { default: Panel } = webTab().load("features/workspace/CustomerServicePanel.tsx", {
    react: h.react,
    "react/jsx-runtime": { ...h.jsx, jsx, jsxs: jsx },
    "lucide-react": { Eye: "eye", ArrowRight: "arrow" },
    "react-router-dom": { Link: "a" },
    "../../routes/registration-shared": { DirectoryPagination: "pager" },
    "../../components/Badges": { PriorityBadge: "priority" },
    "./ServiceDetailUI": { ServiceCard: "card" },
    "./WorkspaceUI": { DataState: "state", EquipmentIdentity: "equipment", Badge: "badge" },
    "./service-detail-data": { serviceLabels: {}, workOrderNextStep: () => [], requestResponsibility: () => [] },
    "./workspace-data": {
      asRow: () => ({}), value: (v, fallback) => v ?? fallback, formatDate: String,
      useWorkspaceData: (area, path) => {
        reads.push(path);
        return { data: { items: area === "requestsLive" ? requests : orders, total: 30 } };
      },
    },
  });
  const render = () => h.render(Panel, { customerId: "c1" });
  const tree = render();
  const links = nodes(tree, n => n.type === "a");
  assert.equal(nodes(tree, n => n.type === "table").length, 2);
  assert.equal(links.filter(n => n.props.title === "Xem chi tiết").length, 4);
  assert.ok(links.some(n => n.props.to === "/app/work-orders?view=list&customerId=c1&serviceRequestId=r1"));
  assert.ok(links.some(n => n.props.to === "/app/service-requests/r2" && n.props.children === "Yêu cầu dịch vụ"));
  assert.equal(nodes(tree, n => n.type === "td" && n.props.children === "Bảo trì định kỳ").length, 1);
  nodes(tree, n => n.type === "pager")[1].props.onChange(2);
  render();
  assert.deepEqual(reads.slice(-2), [
    "/service-requests?customerId=c1&page=1&pageSize=20",
    "/work-orders?customerId=c1&page=2&pageSize=20",
  ]);
});
