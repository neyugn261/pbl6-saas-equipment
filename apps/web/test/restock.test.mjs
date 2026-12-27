import test from "node:test";
import assert from "node:assert/strict";
import { hooks, nodes, webTab } from "./helpers/web-tab.mjs";

test("receipt rows require a bin, suggest only the same SKU and reject occupied positions", async () => {
  const tab = webTab(),
    h = hooks();
  const data = tab.load("features/inventory/warehouse-receipt-data.ts", {
    "../equipment/spreadsheet": tab.load("features/equipment/spreadsheet.ts"),
  });
  const file = new File(
    ["sku,quantity,shelf,level,bin\nA,1,,,\nA,2,,,\nB,3,X,4,Y\nC,4,C,,"],
    "test.csv",
  );
  const parsed = await data.readWarehouseReceipt(file);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.lines.length, 4);
  const { ReceiptPositions } = tab.load(
    "features/inventory/ReceiptPositions.tsx",
    { react: h.react, "react/jsx-runtime": h.jsx },
  );
  let output;
  const render = () =>
    h.render(ReceiptPositions, {
      lines: parsed.lines,
      numbers: parsed.rowNumbers,
      choices: [
        { sku: "A", shelf: "A1", level: "4", bin: "001" },
        { sku: "C", shelf: "C", level: "3", bin: "2" },
      ],
      onApply: (lines) => {
        output = lines;
      },
    });
  const buttons = () => nodes(render(), (n) => n.type === "button");
  const input = (label) =>
    nodes(render(), (n) => n.props["aria-label"] === label)[0];
  assert.ok(buttons().at(-1).props.disabled);
  assert.equal(nodes(render(),n=>n.props.type==="checkbox").length,0);
  buttons()[0].props.onClick();
  assert.equal(input("Kệ * dòng 2").props.value,"A1");
  assert.equal(input("Ô * dòng 2").props.value,"001");
  assert.equal(input("Tầng * dòng 5").props.value,"3");
  buttons().at(-1).props.onClick();
  assert.equal(output,undefined);
  input("Ô * dòng 3").props.onChange({target:{value:""}});
  assert.ok(buttons().at(-1).props.disabled);
  input("Ô * dòng 3").props.onChange({target:{value:"Y"}});
  input("Kệ * dòng 3").props.onChange({target:{value:" x "}});
  assert.ok(buttons().at(-1).props.disabled);
  input("Kệ * dòng 3").props.onChange({target:{value:"A1"}});
  buttons().at(-1).props.onClick();
  assert.equal(output[2].bin,"Y");
  assert.equal(output[1].shelf,"A1");
  assert.equal(output[1].bin,"Y");
});

function restockHarness() {
  const tab = webTab(),
    h = hooks(),
    calls = [];
  const { RestockPanel } = tab.load("features/inventory/RestockPanel.tsx", {
    './RestockReviewContext': { __esModule: true, default: 'restock-review-context' },
    "./InventoryDialog": { InventoryDialog: "inventory-dialog" },
    react: h.react,
    "react/jsx-runtime": h.jsx,
    "../../api/client": {
      api: {
        inventory: async (path, options) => {
          calls.push({ path, options });
          return { id: "r" };
        },
      },
    },
    "../../auth/session": tab.session,
    "../workspace/workspace-data": { useWorkspaceData: () => ({}) },
    "./stock-model-options": {},
    "./RestockEditor": { RestockEditor: "restock-editor" },
    "../../components/Badges": { StatusBadge: "badge" },
    "lucide-react": { Eye: "eye" },
    "../workspace/TableToolbar": { __esModule: true, default: "toolbar" },
    "../../routes/registration-shared": { DirectoryPagination: "pagination" },
    "./WarehouseReceipt": { WarehouseReceipt: "receipt" },
    "./warehouse-receipt-data": {},
    "../equipment/spreadsheet": {},
  });
  return { h, RestockPanel, calls };
}

test("restock loading, failure, empty and populated views are mutually exclusive", () => {
  const { h, RestockPanel } = restockHarness();
  let retries = 0;
  const render = (overrides) =>
    h.render(RestockPanel, {
      warehouse: { id: "w" },
      picked: [],
      rows: [],
      admin: false,
      refresh: () => retries++,
      ...overrides,
    });
  const state = (tree) =>
    nodes(tree, (n) => n.props.className === "restock-state");
  const tables = (tree) => nodes(tree, (n) => n.type === "table");
  const loading = render({ loading: true });
  assert.equal(state(loading)[0].props.role, "status");
  assert.equal(tables(loading).length, 0);
  const failed = render({ loadError: "Offline" });
  assert.equal(state(failed)[0].props.role, "alert");
  assert.equal(tables(failed).length, 0);
  nodes(failed, (n) => n.props.children === "Thử lại")[0].props.onClick();
  assert.equal(retries, 1);
  const empty = render({});
  assert.equal(state(empty)[0].props.role, "status");
  assert.equal(tables(empty).length, 0);
  const loaded = render({
    rows: [{ id: "r", lines: [], code: "DXBS-1", status: "DRAFT" }],
  });
  assert.equal(tables(loaded).length, 1);
  assert.equal(state(loaded).length, 0);
});

test("code and eye open a dialog and closing a deep-linked detail restores the list", () => {
  const { h, RestockPanel } = restockHarness();
  const row = {
    id: "r",
    code: "DXBS-1",
    status: "DRAFT",
    lines: [],
    receipts: [],
    history: [],
  };
  const render = () =>
    h.render(RestockPanel, {
      warehouse: { id: "w", name: "Kho HCM" },
      rows: [row],
      picked: [],
      initialCode: row.code,
    });
  const dialog = () => nodes(render(), (n) => n.type === "inventory-dialog")[0];
  assert.equal(dialog().props.title, "Chi tiết phiếu DXBS-1");
  dialog().props.onClose();
  assert.equal(dialog(), undefined);
  nodes(render(), (n) => n.type === "toolbar")[0].props.onQuery("DXBS");
  for (const action of [
    (n) => n.props.children === row.code,
    (n) => n.props.title === "Xem phiếu DXBS-1",
  ]) {
    nodes(render(), action)[0].props.onClick();
    assert.equal(nodes(dialog(), (n) => n.type === "table").length, 1);
    nodes(dialog(), (n) => n.props.children === "Đóng")[0].props.onClick();
    assert.equal(nodes(render(), (n) => n.type === "table").length, 1);
    assert.equal(
      nodes(render(), (n) => n.type === "toolbar")[0].props.query,
      "DXBS",
    );
  }
});

test("completion is manual, requires a linked receipt and a reason when mismatched", async () => {
  const { h, RestockPanel, calls } = restockHarness();
  const row = {
    id: "r",
    code: "DXBS-1",
    status: "WAITING",
    lines: [],
    receipts: [],
    version: 4,
    history: [],
    discrepancy: true,
  };
  const render = () =>
    h.render(RestockPanel, {
      warehouse: { id: "w" },
      rows: [row],
      admin: false,
      refresh() {},
      picked: [],
      initialCode: row.code,
    });
  const complete = () =>
    nodes(render(), (n) => n.props.children === "Hoàn tất phiếu")[0];
  assert.equal(complete().props.disabled, true);
  assert.equal(nodes(render(), n => n.type === "receipt").length, 1);
  row.receipts.push({ id: "r1", entries: [] });
  assert.equal(nodes(render(), n => n.type === "receipt").length, 0);
  assert.ok(nodes(render(), n => n.props.label === "Đã nhập kho").length);
  row.discrepancy = false;
  assert.equal(complete().props.disabled, false);
  row.discrepancy = true;
  assert.equal(complete().props.disabled, true);
  nodes(render(), (n) => n.type === "input")[0].props.onChange({
    target: { value: "Thiếu một" },
  });
  assert.equal(complete().props.disabled, false);
  assert.equal(calls.length, 0);
  complete().props.onClick();
  assert.equal(calls[0].options.body.action, "complete");
  assert.equal(calls[0].options.body.version, 4);
  assert.equal(calls[0].options.body.note, "Thiếu một");
});

test("linked workbook exports the request code and only positive outstanding approved quantities", async () => {
  const tab = webTab(),
    h = hooks();
  const sheet = tab.load("features/equipment/spreadsheet.ts");
  let blob, workbook;
  const data = tab.load("features/inventory/warehouse-receipt-data.ts", {
    "../equipment/spreadsheet": {
      ...sheet,
      parseXlsxWorkbook: async () => workbook,
    },
  });
  const { RestockPanel } = tab.load("features/inventory/RestockPanel.tsx", {
    './RestockReviewContext': { __esModule: true, default: 'restock-review-context' },
    "./InventoryDialog": { InventoryDialog: "inventory-dialog" },
    react: h.react,
    "react/jsx-runtime": h.jsx,
    "../../api/client": {},
    "../../auth/session": tab.session,
    "../workspace/workspace-data": { useWorkspaceData: () => ({}) },
    "./stock-model-options": {},
    "./RestockEditor": { RestockEditor: "restock-editor" },
    "../../components/Badges": { StatusBadge: "badge" },
    "lucide-react": { Eye: "eye" },
    "../workspace/TableToolbar": { default: "toolbar" },
    "../../routes/registration-shared": { DirectoryPagination: "pagination" },
    "./WarehouseReceipt": { WarehouseReceipt: "receipt" },
    "./warehouse-receipt-data": data,
    "../equipment/spreadsheet": {
      ...sheet,
      downloadBlob: (b) => {
        blob = b;
      },
      makeXlsxWorkbook: (sheets) => {
        workbook = Object.fromEntries(sheets.map((s) => [s.name, s.rows]));
        return sheet.makeXlsxWorkbook(sheets);
      },
    },
  });
  const row = {
    id: "r",
    code: "DXBS-101",
    reason: "Bổ sung",
    status: "WAITING",
    receipts: [],
    version: 4,
    history: [],
    discrepancy: true,
    lines: [
      ["A", "3", "1", "-2"],
      ["B", "0", "0", "0"],
      ["C", "5", "5", "0"],
    ].map(([sku, approved, received, difference]) => ({
      id: sku,
      requested: "5",
      approved,
      received,
      difference,
      snapshot: { sku, name: "Bộ lọc", unit: "cái" },
    })),
  };
  const tree = h.render(RestockPanel, {
    warehouse: { id: "w", name: "Kho A" },
    rows: [row],
    admin: false,
    refresh() {},
    picked: [],
    initialCode: row.code,
  });
  nodes(
    tree,
    (n) => n.props.children === "Tải Excel nhập kho",
  )[0].props.onClick();
  assert.ok((await blob.text()).includes("DXBS-101"));
  const result = await data.readWarehouseReceipt(new File([blob], "nhap.xlsx"));
  assert.equal(result.restockCode, row.code);
  assert.equal(result.lines.length, 1);
  assert.equal(result.lines[0].quantity, "2");
  assert.equal(result.lines[0].sku, "A");
  assert.equal(result.errors.length, 0);
});

test("create opens the inventory dialog with the support picker and saves a catalogue line", () => {
  const { h, RestockPanel } = restockHarness();
  const render = () =>
    h.render(RestockPanel, {
      warehouse: { id: "wh", name: "Kho HCM" },
      rows: [],
      admin: false,
      picked: [],
      initialCode: null,
    });
  const dialog = () => nodes(render(), (n) => n.type === "restock-editor")[0];
  assert.equal(dialog(), undefined);
  nodes(
    render(),
    (n) => n.type === "button" && n.props.className === "ws-button",
  )[0].props.onClick();
  assert.equal(dialog().props.warehouse, "Kho HCM");
  const tab = webTab(),
    editor = hooks(),
    line = hooks();
  const models = {
    useStockModelOptions: () => ({
      items: [
        { id: "m1", modelCode: "M1", manufacturer: "Sharp", status: "ACTIVE" },
      ],
    }),
  };
  const { ReceiptPartPicker } = tab.load(
    "features/inventory/ReceiptPartPicker.tsx",
    {
      "react/jsx-runtime": line.jsx,
      "../../components/DirectorySearchPicker": {
        DirectorySearchPicker: "picker",
      },
    },
  );
  const support = tab.load("features/inventory/SupportDocumentForm.tsx", {
    react: line.react,
    "react/jsx-runtime": line.jsx,
    "lucide-react": {},
    "../workspace/workspace-data": {},
    "./stock-model-options": models,
    "./ReceiptPartPicker": { ReceiptPartPicker },
  });
  const { RestockEditor } = tab.load("features/inventory/RestockEditor.tsx", {
    "./RestockPartFields": tab.load(
      "features/inventory/RestockPartFields.tsx",
      {
        react: editor.react,
        "react/jsx-runtime": editor.jsx,
      },
    ),
    react: editor.react,
    "react/jsx-runtime": editor.jsx,
    "lucide-react": {},
    "./InventoryDialog": { InventoryDialog: "dialog" },
    "./SupportDocumentForm": support,
    "./stock-model-options": models,
  });
  let saved;
  const form = () =>
    editor.render(RestockEditor, {
      ...dialog().props,
      save: (data) => {
        saved = data;
      },
    });
  const dialogs = () => nodes(form(), (n) => n.type === "dialog");
  assert.equal(dialogs().length, 1);
  const entry = () =>
    line.render(
      support.SupportLine,
      nodes(form(), (n) => n.type === support.SupportLine)[0].props,
    );
  const picker = () =>
    ReceiptPartPicker(
      nodes(entry(), (n) => n.type === ReceiptPartPicker)[0].props,
    ).props;
  assert.equal(picker().path, "/parts?sort=name");
  nodes(entry(), (n) => n.type === "select")[2].props.onChange({
    target: { value: "m1" },
  });
  assert.equal(picker().path, "/parts?sort=name&compatibleModelId=m1");
  picker().onSelect({
    id: "part-1",
    sku: "P1",
    name: "Lõi lọc",
    unit: "cái",
    trackingMode: "LOT",
    compatibleModels: ["m1"],
  });
  assert.equal(nodes(entry(), (n) => n.type === "input").length, 1);
  nodes(entry(), (n) => n.props.inputMode === "decimal")[0].props.onChange({
    target: { value: "3" },
  });
  nodes(form(), (n) => n.type === "form")[0].props.onSubmit({
    preventDefault() {},
  });
  assert.equal(saved.lines[0].partId, "part-1");
  assert.equal(saved.lines[0].quantity, "3");
  const openPart = () =>
    nodes(
      form(),
      (n) => n.props.children === "Khai báo phụ tùng mới",
    )[0].props.onClick();
  openPart();
  assert.equal(dialogs().length, 2);
  assert.equal(dialogs()[1].props.title, "Khai báo phụ tùng mới");
  assert.equal(nodes(dialogs()[0], (n) => n.type === "form").length, 1);
  const name = () => nodes(dialogs()[1], (n) => n.type === "input")[0];
  name().props.onChange({ target: { value: "Bỏ qua" } });
  dialogs()[1].props.onClose();
  assert.equal(dialogs().length, 1);
  openPart();
  assert.equal(name().props.value, "");
  name().props.onChange({ target: { value: "Bộ lọc mới" } });
  nodes(dialogs()[1], (n) => n.type === "form")[0].props.onSubmit({
    preventDefault() {},
  });
  assert.equal(dialogs().length, 1);
  assert.equal(saved.lines.length, 1);
  nodes(dialogs()[0], (n) => n.props.children === "Sửa")[0].props.onClick();
  assert.equal(name().props.value, "Bộ lọc mới");
  nodes(dialogs()[1], (n) => n.props.children === "Hủy")[0].props.onClick();
  nodes(dialogs()[0], (n) => n.type === "form")[0].props.onSubmit({
    preventDefault() {},
  });
  assert.equal(saved.lines[0].quantity, "3");
  assert.equal(saved.lines[1].part.name, "Bộ lọc mới");
  assert.equal(saved.lines[1].part.trackingMode, "NONE");
  assert.equal(saved.lines[1].part.trackExpiry, false);
  dialogs()[0].props.onClose();
  assert.equal(dialog(), undefined);
});

test("group suggestions allow both existing and new names", () => {
  const h = hooks();
  const { PartGroupField } = webTab().load(
    "features/inventory/RestockPartFields.tsx",
    {
      react: h.react,
      "react/jsx-runtime": h.jsx,
    },
  );
  let value = "";
  const render = () =>
    h.render(PartGroupField, {
      value,
      groups: ["Điện", "Điện", "Bơm"],
      onChange: (next) => {
        value = next;
      },
    });
  const type = (text) =>
    nodes(render(), (n) => n.type === "input")[0].props.onChange({
      target: { value: text },
    });
  type("đi");
  const results = nodes(render(), (n) => n.props.role === "option");
  assert.equal(results.length, 1);
  results[0].props.onClick();
  assert.equal(value, "Điện");
  type("Van nước");
  assert.equal(nodes(render(), (n) => n.props.role === "option").length, 0);
  assert.equal(value, "Van nước");
});

test("compatible models keep selections across brand and category filters", () => {
  const h = hooks();
  const { CompatibleModels } = webTab().load(
    "features/inventory/RestockPartFields.tsx",
    {
      react: h.react,
      "react/jsx-runtime": h.jsx,
    },
  );
  const items = [
    { id: "1", manufacturerName: "A", categoryName: "X" },
    { id: "2", manufacturerName: "A", categoryName: "Y" },
    { id: "3", manufacturer: "B", category: "X" },
  ];
  let selected = [];
  const render = () =>
    h.render(CompatibleModels, {
      catalog: { items },
      selected,
      onChange: (next) => {
        selected = next;
      },
    });
  const filter = (i, value) =>
    nodes(render(), (n) => n.type === "select")[i].props.onChange({
      target: { value },
    });
  const boxes = () => nodes(render(), (n) => n.type === "input");
  filter(0, "A");
  assert.equal(boxes().length, 2);
  filter(1, "Y");
  assert.equal(boxes().length, 1);
  boxes()[0].props.onChange({ target: { checked: true } });
  filter(0, "B");
  assert.equal(boxes().length, 1);
  boxes()[0].props.onChange({ target: { checked: true } });
  assert.deepEqual([...selected], ["2", "3"]);
  filter(0, "");
  assert.equal(boxes()[1].props.checked, true);
});
