import test from "node:test";
import assert from "node:assert/strict";
import { hooks, nodes, webTab } from "./helpers/web-tab.mjs";
import { detailUI, expand } from "./helpers/service-detail.mjs";

function setup(order, mutation = async () => ({}), sources = {}) {
  const calls = [],
    h = hooks(),
    tab = webTab(async () => {
      throw new Error("Unexpected fetch");
    });
  const data = tab.load("features/workspace/service-detail-data.ts");
  tab.session.useSession = () => ({profile:{id:"manager",userType:"TENANT_STAFF",roles:["SERVICE_MANAGER"]}});
  const module = tab.load("features/workspace/ServiceManagerWorkOrder.tsx", {
    react: { ...h.react, lazy: () => "order-record-dialog", Suspense: "suspense" },
    "react/jsx-runtime": h.jsx,
    "react-router-dom": { Link: "a", Navigate:"redirect", useLocation:()=>({state:{returnTo:"/app/dashboard?tab=maintenance"}}), useParams: () => ({ id: "order" }) },
    "lucide-react": {
      CalendarDays: "icon",
      CircleAlert: "icon",
      UserRound: "icon",
      Wrench: "icon",
    },
    "../../api/client": {
      ...tab.client,
      api: {
        workorders: async (path, options) => {
          calls.push({ path, options });
          return mutation(path, options);
        },
      },
    },
    "../../auth/session": tab.session,
    "../../display-names": tab.load("display-names.ts"),
    "../../routes/ModelPolicyPanels": { WorkOrderChecklist: "checklist" },
    "../attachments/AttachmentsPanel": { AttachmentsPanel: "attachments" },
    "../inventory/PartRequests": { WorkOrderPartRequests: "part-requests" },
    "../inventory/RecommendedParts": { RecommendedParts: 'recommended-parts' },
    "./WorkspaceUI": {
      Badge: "badge",
      DataState: "data-state",
      EmptyState: "empty-state",
      RelatedName: "related-name",
    },
    "./workspace-data": {
      ...tab.load("features/workspace/workspace-data.ts", {
        react: h.react,
        "../../api/client": tab.client,
        "../../auth/session": tab.session,
      }),
      useWorkspaceData: (area, path) => ({
        data: area === "workorders" ? order : area === "inventory" ? sources.parts ?? [] :
          path?.endsWith("/work-orders/order") ? {status:"AVAILABLE",data:sources} : {assetCode:"SA-003"},
        loading:false,
      }),
    },
    "./ServiceDetailUI": detailUI(tab, h),
    "./WorkOrderReadiness": { default: "readiness", WorkOrderLocation: "work-location" },
    "../../components/Badges": { PriorityBadge: "priority" },
    "../../routes/registration-shared": { DirectoryPicker: "picker" },
    "./service-request/DispatchCalendar": { DispatchCalendar: "calendar" },
    "./service-request/dispatch-calendar": tab.load("features/workspace/service-request/dispatch-calendar.ts"),
    "./service-request/use-dispatch-calendar": {
      useDispatchCalendar: (tech, exclude, selection) => ({
        ...selection, tech, exclude, now: Date.now(), valid: !!tech && !sources.conflict,
      }),
    },
    "./service-detail-data": data,
    "./service-request/service-request-workspace.css": {},
    "./work-order-workspace.css": {},
  });
  let refreshes = 0;
  return {
    calls,
    tab,
    data,
    h,
    refreshes: () => refreshes,
    page: (props) => h.render(module.default, props),
    render: () =>
      h.render(module.ManagerOrderActions, {
        order,
        id: "order",
        refresh: () => refreshes++,
      }),
  };
}
test("linked work opens inside its request and keeps the dashboard return location",()=>{
  const s=setup({...editable,equipmentId:"e",workOrderNo:"WO-123"});
  const redirect=nodes(s.page(),n=>n.type==="redirect")[0];
  assert.equal(redirect.props.to.pathname,"/app/service-requests/request");
  assert.equal(redirect.props.to.search,"?order=order");
  assert.equal(redirect.props.state.returnTo,"/app/dashboard?tab=maintenance");
  const embedded={embeddedId:"order",requestId:"request"};
  const page=s.page(embedded);
  assert.equal(nodes(page,n=>n.type==="redirect" || n.type==="header" || n.props.title==="Thiết bị & khách hàng").length,0);
  assert.equal(nodes(page,n=>n.type?.name==="ManagerOrderActions").length,1);
  const previous=s.page({...embedded,readOnly:true});
  assert.equal(nodes(previous,n=>n.type?.name==="ManagerOrderActions").length,0);
  assert.equal(nodes(s.page({...embedded,requestId:"other"}),n=>n.props.role==="alert").length,1);
});
const prevent = { preventDefault() {} };
const editable = {
  scheduledStart: "2099-01-01T01:00:00.000Z",
  scheduledEnd: "2099-01-01T02:00:00.000Z",
  status: "CREATED",
  allowedActions: ["assign", "update", "cancel"],
  serviceRequestId: "request",
};
test("Service Manager actions submit one intent on a double click and retain server action authority", async () => {
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const s = setup(editable, () => pending);
  let tree = s.render();
  nodes(tree, (n) => n.type === "picker")[0].props.onChange("technician");
  tree = s.render();
  const form = nodes(tree, (n) => n.type === "form")[0];
  const first = form.props.onSubmit(prevent);
  const second = form.props.onSubmit(prevent);
  assert.equal(s.calls.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(s.calls[0])), {
    path: "/work-orders/order/assign",
    options: { method: "POST", body: { technicianId: "technician", scheduledStart: editable.scheduledStart, scheduledEnd: editable.scheduledEnd } },
  });
  release({});
  await Promise.all([first, second]);
  assert.equal(s.refreshes(), 1);
  const readonly = setup({ status: "COMPLETED", allowedActions: [] });
  assert.equal(nodes(readonly.render(), (n) => n.type === "form").length, 0);
});
test("manager can schedule a due maintenance order without a service request", async () => {
  const s = setup({
    ...editable, type: "MAINTENANCE", maintenanceTaskId: "task", serviceRequestId: null,
    scheduledStart: "2099-12-27T17:00:00Z", scheduledEnd: null,
  });
  const submit = () => nodes(s.render(), n => n.type === "form")[0].props.onSubmit(prevent);
  nodes(s.render(), n => n.type === "picker")[0].props.onChange("technician");
  await submit();
  assert.equal(s.calls.length, 0);
  const calendar = nodes(s.render(), n => n.type === "calendar")[0];
  assert.equal(calendar.props.state.exclude, "order");
  assert.equal(calendar.props.state.start, "");
  calendar.props.change({day:"2099-12-28",start:"2099-12-28T08:00",end:"2099-12-28T09:30"});
  await submit();
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0].path, "/work-orders/order/assign");
  assert.equal(s.calls[0].options.body.technicianId, "technician");
  assert.equal(s.calls[0].options.body.scheduledStart, "2099-12-28T01:00:00.000Z");
  assert.equal(s.calls[0].options.body.scheduledEnd, "2099-12-28T02:30:00.000Z");
  assert.equal(s.refreshes(), 1);
});

test("unknown write result blocks replay and never reports saved", async () => {
  const s = setup(editable, async () => {
    throw new TypeError("Connection lost");
  });
  let tree = s.render();
  nodes(tree, (n) => n.type === "picker")[0].props.onChange("technician");
  tree = s.render();
  await nodes(tree, (n) => n.type === "form")[0].props.onSubmit(prevent);
  tree = s.render();
  await nodes(tree, (n) => n.type === "form")[0].props.onSubmit(prevent);
  assert.equal(s.calls.length, 1);
  assert.ok(JSON.stringify(tree).includes("Chưa xác định thao tác"));
  assert.equal(JSON.stringify(tree).includes("Đã lưu thay đổi."), false);
});
test("Vietnam schedule input is converted to UTC with a complete valid interval", async () => {
  const s = setup({...editable,currentTechnicianId:"tech",status:"ASSIGNED"});
  const calendar = nodes(s.render(), n => n.type === "calendar")[0];
  assert.equal(calendar.props.state.tech,"tech");
  calendar.props.change({day:"2099-11-07",start:"2099-11-07T09:00",end:"2099-11-07T10:30"});
  const tree = s.render();
  await nodes(tree, (n) => n.type === "form")[0].props.onSubmit(prevent);
  assert.equal(s.calls[0].options.method, "PATCH");
  assert.equal(
    s.calls[0].options.body.scheduledStart,
    "2099-11-07T02:00:00.000Z",
  );
  assert.equal(
    s.calls[0].options.body.scheduledEnd,
    "2099-11-07T03:30:00.000Z",
  );
});
test("cancellation requires a reason and preserves the Service Request by default", async () => {
  const s = setup(editable);
  let tree = s.render();
  nodes(
    tree,
    (n) => n.type === "button" && n.props.children === "Hủy công việc",
  )[0].props.onClick();
  tree = s.render();
  await nodes(tree, (n) => n.type === "form")[0].props.onSubmit(prevent);
  assert.equal(s.calls.length, 0);
  nodes(tree, (n) => n.type === "textarea")[0].props.onChange({
    target: { value: "  Khách đổi lịch, cần tạo lại lệnh  " },
  });
  tree = s.render();
  await nodes(tree, (n) => n.type === "form")[0].props.onSubmit(prevent);
  assert.deepEqual(JSON.parse(JSON.stringify(s.calls[0].options.body)), {
    reason: "Khách đổi lịch, cần tạo lại lệnh",
    cancelServiceRequest: false,
  });
});
test("old session cannot submit actions or refresh a new session after a late success", async () => {
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const s = setup(editable, () => pending);
  let tree = s.render();
  nodes(tree, (n) => n.type === "picker")[0].props.onChange("technician");
  tree = s.render();
  const action = nodes(tree, (n) => n.type === "form")[0].props.onSubmit(
    prevent,
  );
  s.tab.changeSession();
  release({});
  await action;
  assert.equal(s.refreshes(), 0);
  await nodes(tree, (n) => n.type === "form")[0].props.onSubmit(prevent);
  assert.equal(s.calls.length, 1);
});
test("business metadata hides internal UUID references and preserves readable before/after values", () => {
  const tab = webTab(async () => {}),
    h = hooks(),
    ui = detailUI(tab, h);
  const tree = expand(
    h.render(ui.BusinessValues, {
      data: {
        equipmentId: "c9d5b4a3-1840-49ef-9dc8-536b68fab8a8",
        before: { status: "ACTIVE" },
        after: { status: "INACTIVE" },
      },
    }),
  );
  const text = JSON.stringify(tree);
  assert.equal(text.includes("c9d5b4a3"), false);
  assert.ok(text.includes("Giá trị trước sự kiện"));
  assert.ok(text.includes("Ngừng hoạt động"));
});
test("maintenance history translates context and does not imply a missing fixed end date for an unlimited plan", () => {
  const tab = webTab(async () => {}), h = hooks(), ui = detailUI(tab, h);
  const tree = expand(h.render(ui.BusinessValues, {
    data: {
      planName: "Bảo trì máy bơm MB-001",
      anchorDate: "2026-11-12",
      termMode: "UNLIMITED",
      termYears: null,
      endDate: null,
      frequencyUnit: "MONTH",
      frequencyValue: 3,
      status: "WORK_ORDER_CREATED",
    },
  }));
  const text = JSON.stringify(tree);
  for (const label of ["Tên kế hoạch bảo trì", "Ngày làm mốc tính chu kỳ", "12/11/2026",
    "Không giới hạn thời gian (đến khi ngừng kế hoạch)", "tháng", "Đã tạo lệnh công việc"]) {
    assert.ok(text.includes(label), label);
  }
  for (const raw of ["anchor Date", "term Mode", "UNLIMITED", "WORK_ORDER_CREATED", "Số năm áp dụng", "Ngày kết thúc kế hoạch"]) {
    assert.equal(text.includes(raw), false, raw);
  }
});
test("maintenance changes show the earlier value first even when JSON returns after before before", () => {
  const tab = webTab(async () => {}), h = hooks(), ui = detailUI(tab, h);
  const tree = expand(h.render(ui.BusinessValues, {
    data: { nextDueDate: { after: "2027-02-12", before: "2026-11-12" } },
  }));
  const text = JSON.stringify(tree);
  assert.ok(text.indexOf("Giá trị trước sự kiện") < text.indexOf("Giá trị sau sự kiện"));
  assert.ok(text.indexOf("12/11/2026") < text.indexOf("12/02/2027"));
  assert.ok(text.includes("Kỳ đến hạn kế tiếp"));
});
test("metadata preserves notes, invalid dates, zero and explicit fixed-year and warranty-end terms", () => {
  const tab = webTab(async () => {}), h = hooks(), ui = detailUI(tab, h);
  const text = JSON.stringify(expand(h.render(ui.BusinessValues, {
    data: { note: "UNLIMITED", anchorDate: "2026-02-30", termMode: "YEARS", termYears: 3, frequencyValue: 0 },
  })));
  assert.ok(text.includes("UNLIMITED"));
  assert.ok(text.includes("2026-02-30"));
  assert.ok(text.includes("Theo số năm quy định"));
  assert.ok(text.includes("Số năm áp dụng"));
  assert.ok(text.includes('"0"'));
  const warranty = JSON.stringify(expand(h.render(ui.BusinessValues, {
    data: { termMode: "WARRANTY_END", endDate: "2027-11-12", termYears: null },
  })));
  assert.ok(warranty.includes("Đến khi hết bảo hành"));
  assert.ok(warranty.includes("12/11/2027"));
  assert.equal(warranty.includes("Số năm áp dụng"), false);
});
test("history comparison uses one row per changed field and omits empty or unchanged values and internal references", () => {
  const tab = webTab(async () => {}), h = hooks(), ui = detailUI(tab, h);
  const tree = expand(h.render(ui.BusinessChanges, {
    data: {
      status: { after: "WORK_ORDER_CREATED", before: "PENDING" },
      nextDueDate: { after: "2027-02-12", before: "2026-11-12" },
      description: { before: null, after: null },
      frequencyValue: { before: 0, after: 3 },
      termMode: { before: "YEARS", after: "YEARS" },
      equipmentId: { before: null, after: "c9d5b4a3-1840-49ef-9dc8-536b68fab8a8" },
    },
  }));
  const rows = nodes(tree, n => n.type === "tr");
  assert.equal(rows.length, 4); // Heading plus three changed fields.
  assert.deepEqual(nodes(rows[0], n => n.type === "th").map(n => n.props.children), ["Thông tin", "Giá trị cũ", "Giá trị mới"]);
  const status = JSON.stringify(rows[1]);
  assert.ok(status.indexOf("Chờ thực hiện") < status.indexOf("Đã tạo lệnh công việc"));
  const date = JSON.stringify(rows[2]);
  assert.ok(date.indexOf("12/11/2026") < date.indexOf("12/02/2027"));
  const visible = JSON.stringify(tree);
  assert.equal(visible.includes("c9d5b4a3"), false);
  assert.equal(visible.includes("Mô tả"), false);
  assert.equal(visible.includes("Thời hạn áp dụng"), false);
  assert.ok(visible.includes('"0"'));
});
test("history comparison supports older snapshots and keeps unstructured legacy data readable", () => {
  const tab = webTab(async () => {}), h = hooks(), ui = detailUI(tab, h);
  const tree = expand(h.render(ui.BusinessChanges, {
    data: { after: { status: "INACTIVE", name: "Kế hoạch A" }, before: { status: "ACTIVE", name: "Kế hoạch A" } },
  }));
  assert.equal(nodes(tree, n => n.type === "tr").length, 2);
  const text = JSON.stringify(tree);
  assert.ok(text.indexOf("Đang hoạt động") < text.indexOf("Ngừng hoạt động"));
  const legacy = JSON.stringify(expand(h.render(ui.BusinessChanges, { data: { note: "Nội dung cũ" } })));
  assert.ok(legacy.includes("Nội dung cũ"));
  const oldFormat = expand(h.render(ui.BusinessChanges, {
    data: { frequencyValue: { old: 0, new: 3 } },
  }));
  assert.equal(nodes(oldFormat, n => n.type === "tr").length, 2);
  assert.ok(JSON.stringify(oldFormat).includes('"0"'));
});
test("money display keeps exact decimal strings; completed and cancelled guidance does not imply success or reopen", () => {
  const tab = webTab(async () => {}),
    data = tab.load("features/workspace/service-detail-data.ts");
  assert.equal(
    data.formatServiceMoney("123456789012345678.90"),
    "123.456.789.012.345.678,9 VND",
  );
  assert.equal(data.formatServiceMoney(null), "Chưa có số tiền");
  assert.ok(
    data.workOrderNextStep({ status: "COMPLETED" })[1].includes("Đọc báo cáo"),
  );
  assert.ok(
    data
      .workOrderNextStep({ status: "CANCELLED" })[1]
      .includes("Xem lý do hủy"),
  );
});

test("work order uses the request layout and actual available history without premature sections", () => {
  const s = setup({...editable, equipmentId:"eq",type:"MAINTENANCE",serviceRequestId:null, scheduledEnd:null},
    undefined,{history:{status:"AVAILABLE",data:[{newStatus:"CREATED"}]},assignments:{status:"AVAILABLE",data:[]}});
  const page=s.page();
  const classes = nodes(page,n=>n.props.className).map(n=>n.props.className);
  assert.ok(classes.includes("customer-request"));
  assert.ok(classes.includes("sm-request-columns customer-overview"));
  assert.ok(classes.includes("sm-request-aside"));
  assert.equal(nodes(page,n=>n.props.to === "/app/dashboard?tab=maintenance").length,1);
  assert.equal(nodes(page,n=>n.props.title==="Lịch sử xử lý").length,1);
  assert.equal(nodes(page,n=>n.props.title==="Lịch sử phân công").length,0);
  assert.equal(nodes(page,n=>["order-execution","order-parts","order-report"].includes(n.props.id)).length,0);
  assert.equal(nodes(page,n=>n.props["aria-label"]==="Điều phối và lịch thực hiện").length,0);
});
test("a technician is selected before showing the shared calendar and a conflict blocks assignment",async()=>{
  const s=setup({...editable,branchId:"hcm"},undefined,{conflict:true});
  const tree=s.render();
  const picker=nodes(tree,n=>n.type==="picker")[0];
  assert.equal(picker.props.path,"/technicians?branchId=hcm");
  assert.equal(picker.props.optionDisabled({status:"OFF_DUTY"}),true);
  assert.equal(nodes(tree,n=>n.type==="calendar").length,0);
  picker.props.onChange("tech");
  const selected=s.render();
  assert.equal(nodes(selected,n=>n.type==="calendar").length,1);
  assert.equal(nodes(selected,n=>n.props.type==="submit")[0].props.disabled,true);
  await nodes(selected,n=>n.type==="form")[0].props.onSubmit(prevent);
  assert.equal(s.calls.length,0);
});
test("completed work shows available results and assignment history without an empty parts list",()=>{
  const s=setup({status:"COMPLETED",equipmentId:"eq",allowedActions:[]},undefined,{
    report:{status:"AVAILABLE",data:{result:"RESOLVED"}},
    assignments:{status:"AVAILABLE",data:[{technicianId:"t"}]},
    history:{status:"NOT_FOUND",data:null}
  });
  const tree=s.page();
  assert.equal(nodes(tree,n=>n.props.id==="order-report").length,1);
  assert.equal(nodes(tree,n=>n.props.title==="Lịch sử phân công").length,1);
  assert.equal(nodes(tree,n=>n.props.title==="Lịch sử xử lý").length,0);
  assert.equal(nodes(tree,n=>n.props.id==="order-parts").length,0);
});
test("related records open a dialog in place and keep the current work order", () => {
  const s = setup({ ...editable, serviceRequestId: null, maintenanceTaskId: "task", equipmentId: "eq" });
  const block = nodes(s.page(), n => n.type?.name === "RelatedRecords")[0];
  const render = () => s.h.render(block.type, block.props);
  for (const [index, kind, id] of [[0, "maintenance", "task"], [1, "equipment", "eq"]]) {
    const page = render();
    assert.equal(nodes(page, n => n.type === "a").length, 0);
    nodes(page, n => n.props["aria-haspopup"] === "dialog")[index].props.onClick();
    const dialog = nodes(render(), n => n.type === "order-record-dialog")[0];
    assert.equal(dialog.props.kind, kind);
    assert.equal(dialog.props.id, id);
    assert.equal(dialog.props.orderId, "order");
    dialog.props.close();
    assert.equal(nodes(render(), n => n.type === "order-record-dialog").length, 0);
  }
});

test("completed request sections isolate the report, log, history and inventory", () => {
  const s = setup({equipmentId:"eq", status:"COMPLETED", serviceRequestId:"sr", allowedActions:[]}, undefined, {
    report:{status:"AVAILABLE",data:{result:"RESOLVED"}},
    logs:{status:"AVAILABLE",data:[{id:"log"}]},
    assignments:{status:"AVAILABLE",data:[{technicianId:"t"}]},
  });
  const ids = ["report", "execution", "history", "parts"];
  for (const resultSection of ["overview", ...ids]) {
    const page = s.page({embeddedId:"order", requestId:"sr", readOnly:true, resultSection});
    for (const key of ids) {
      assert.equal(nodes(page, n=>n.props.id==="order-"+key).length, Number(key===resultSection), resultSection+" / "+key);
    }
  }
});
