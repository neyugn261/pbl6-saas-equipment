import test from "node:test";
import assert from "node:assert/strict";
import { hooks, nodes, webTab } from "./helpers/web-tab.mjs";

const plan = {
  id: "plan", status: "ACTIVE", name: "Bảo trì tủ lạnh MB-001",
  scheduleMode: "FIXED_DATES", fixedDates: ["2026-12-28", "2027-03-28"],
  endDate: "2027-09-28", updatedAt: "2026-12-28T00:00:00.000Z",
  checklist: [{ id: "item", title: "Kiểm tra", action: "INSPECT", instructions: "", required: true, allowNotApplicable: false }],
};

function setup(error = "") {
  const tab = webTab();
  const trigger = hooks(), dialog = hooks(), form = hooks(), calls = [];
  const { default: Button } = tab.load("features/workspace/MaintenanceAdjustmentButton.tsx", {
    react: { useRef: form.react.useRef, useState: (initial) => host.react.useState(initial) },
    "react/jsx-runtime": form.jsx,
    "react-router-dom": { Link: "a" },
    "lucide-react": { CalendarDays: "icon", Plus: "icon", Trash2: "icon" },
    "../../auth/session": { ...tab.session, useSession: () => ({ profile: { roles: ["SERVICE_MANAGER"] } }) },
    "../../api/client": { api: { maintenance: async (path, options) => calls.push({path,options}) } },
    "../../routes/administration-ui": { AdminDialog: "dialog" },
    "../../routes/registration-data": {
      useDirectory: (_, path) => {
        if (!path) return {};
        assert.equal(path, "/maintenance-plans/plan/adjustment-context");
        return error ? { error } : { value: { plan, generatedDates: [plan.fixedDates[0]] } };
      },
      errorText: String,
    },
    "./maintenance-and-skills.css": {},
  });
  let host = trigger;
  const button = () => trigger.render(Button, { planId: plan.id, compact: true });
  const control = nodes(button(), n => n.type === "button")[0];
  assert.ok(control.props.children.includes("Điều chỉnh"));
  control.props.onClick();
  const child = nodes(button(), n => n.type?.name === "AdjustmentDialog")[0];
  host = dialog;
  const modal = dialog.render(child.type, child.props);
  const fields = nodes(modal,n => n.type?.name === "AdjustmentForm")[0];
  host = form;
  return { modal, calls, render: () => form.render(fields.type, fields.props) };
}

test("adjusting a plan keeps generated visits locked and saves content without changing the schedule",async()=>{
  const {calls,render} = setup();
  const tree = render();
  const columns = nodes(tree,n => n.props.className === "maintenance-adjust-columns")[0];
  assert.equal(nodes(columns,n => n.type === "section").length,2);
  assert.equal(nodes(tree,n => n.type === "details").length,1);
  const dates = nodes(tree,n => n.props.type === "date");
  assert.equal(dates[0].props.disabled,true);
  assert.equal(dates[1].props.disabled,false);
  const areas = nodes(tree,n => n.type === "textarea");
  areas.find(n=>n.props.maxLength === 10000).props.onChange({target:{value:"Kiểm tra cảm biến"}});
  areas.find(n=>n.props.maxLength === 1000).props.onChange({target:{value:"Bổ sung nội dung"}});
  await render().props.onSubmit({preventDefault(){}});
  assert.equal(calls.length,1);
  const {path,options} = calls[0];
  assert.equal(path,"/maintenance-plans/plan");
  assert.equal(options.method,"PATCH");
  assert.equal(options.body.expectedUpdatedAt,plan.updatedAt);
  assert.equal(options.body.description,"Kiểm tra cảm biến");
  assert.equal(options.body.reason,"Bổ sung nội dung");
  assert.equal(options.body.fixedDates,undefined);
});
test("an inaccessible plan shows a Vietnamese explanation without an edit form",()=>{
  const {modal}=setup("404 · Resource not found");
  assert.match(nodes(modal,n=>n.props.role==="alert")[0].props.children,/phạm vi được phép/);
  assert.equal(nodes(modal,n=>n.type?.name==="AdjustmentForm").length,0);
});
