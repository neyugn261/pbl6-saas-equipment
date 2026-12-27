import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { hooks, nodes, settle, webTab } from "./helpers/web-tab.mjs";
import { pageTitleUI } from "./helpers/service-detail.mjs";

function setup(
  fetch,
  profile = {
    id: "admin",
    tenantId: "tenant-a",
    customerId: null,
    roles: ["TENANT_ADMIN"],
    userType: "TENANT_STAFF",
  },
  params = {},
  search = "",
) {
  const tab = webTab(fetch),
    host = hooks(),
    navigations = [];
  tab.session.useSession = () => ({ profile });
  const directory = tab.load("routes/registration-data.ts", {
    react: host.react,
    "../api/client": tab.client,
    "../auth/session": tab.session,
  });
  const formGlobals = {
    FormData: class {
      constructor(form) {
        this.form = form;
      }
      entries() {
        return Object.entries(this.form.fields);
      }
    },
  };
  const administration = tab.load(
    "routes/administration-ui.tsx",
    {
      react: host.react,
      "react/jsx-runtime": host.jsx,
      "lucide-react": { X: "icon" },
      "../auth/session": tab.session,
      "../components/PageTitle": pageTitleUI(tab, host),
      "./registration-data": directory,
      "./live-administration.css": {},
    },
    formGlobals,
  );
  const forms = tab.load(
    "routes/administration-form.ts",
    {
      react: host.react,
      "../auth/session": tab.session,
      "./registration-data": directory,
    },
    formGlobals,
  );
  const pages = tab.load(
    "routes/LiveAdministration.tsx",
    {
      "../components/DirectoryExport": {
        __esModule: true,
        default: "directory-export",
      },
      "./InvitePage": { __esModule: true, default: "invite-page" },
      "./SiteMembers": { SiteLocations: "locations" },
      "./SiteIssues": { SiteEquipment: "site-equipment" },
      "../features/platform/PlatformPicker": {
        __esModule: true,
        default: "directory-picker",
      },
      "../features/platform/PlatformPages": {
        PlatformAuditPage: "platform-audit",
        PlatformUsagePage: "platform-usage",
        TenantSubscriptionOverview: "tenant-subscription",
      },
      "../features/platform/platform-data": tab.load(
        "features/platform/platform-data.ts",
      ),
      "../features/workspace/ServiceDetailUI": {
        ServiceCard: "section",
        ServiceFacts: "facts",
        ServiceSections: "sections",
      },
      "../features/workspace/TableToolbar": {
        __esModule: true,
        default: "table-toolbar",
      },
      "./registration-shared": {
        DirectoryPagination: "directory-pagination",
        DirectoryPicker: "directory-picker",
        SetupPage: "setup-page",
      },
      "./administration-ui": administration,
      "./administration-form": forms,
      "./TenantContracts": { default: "tenant-contracts" },
      "./SiteAccounts": {
        SiteAccounts: "site-accounts",
        ManagerInviteDialog: "manager-invite",
      },
      "./tenant-contract-data": tab.load("routes/tenant-contract-data.ts"),
      "./StaffCreateDialog": {
        __esModule: true,
        default: "staff-create-dialog",
      },
      "./StaffInvitations": { __esModule: true, default: "staff-invitations" },
      "./UserManagement": { __esModule: true, default: "user-management" },
      "./TenantProvisioning": { PlatformTenantAdmins: "tenant-admins" },
      "../features/workspace/LocationTreeView": {
        SiteLocationContents: "site-location-contents",
      },
      "../features/equipment/EquipmentDirectory": {
        __esModule: true,
        default: "equipment-directory",
      },
      react: host.react,
      "react/jsx-runtime": host.jsx,
      "lucide-react": {
        ArrowRight: "icon",
        Building2: "icon",
        Mail: "icon",
        MapPin: "icon",
        Pencil: "icon",
        Plus: "icon",
        UserCog: "icon",
        UserPlus: "icon",
      },
      "react-router-dom": {
        Link: "link",
        useNavigate: () => (path) => navigations.push(path),
        useParams: () => params,
        useSearchParams: () => {
          const [query, setQuery] = host.react.useState(
            () => new URLSearchParams(search),
          );
          return [query, (next) => setQuery(new URLSearchParams(next))];
        },
      },
      "../api/client": tab.client,
      "../auth/session": tab.session,
      "../components/Badges": { StatusBadge: "badge" },
      "./registration-data": directory,
      "../components/PageTitle": pageTitleUI(tab, host),
      "./PasswordPages": { ChangePasswordPanel: "ChangePasswordPanel" },
      "./live-administration.css": {},
      "./equipment-registration.css": {},
      "../features/workspace/role-workspace": tab.load(
        "features/workspace/role-workspace.ts",
      ),
    },
    formGlobals,
  );
  return {
    tab,
    host,
    pages,
    navigations,
    administration,
    forms,
    formGlobals,
    directory,
  };
}
function loadRegistrationRequests(
  { tab, host, administration, forms, directory },
  record,
) {
  const isolated = { page: hooks(), editor: hooks() };
  let scope = "page";
  for (const name of ["useState", "useRef", "useEffect", "useMemo", "useId"]) {
    host.react[name] = (...args) => isolated[scope].react[name](...args);
  }
  const requests = tab.load(
    "features/platform/PlatformRegistrationRequests.tsx",
    {
      "../../components/Badges": { StatusBadge: "badge" },
      "./PlatformFilters": { PlatformFilters: "filters" },
      react: host.react,
      "react/jsx-runtime": host.jsx,
      "react-router-dom": {
        Link: "link",
        useParams: () => ({ id: "request-1" }),
        useSearchParams: () => [new URLSearchParams(), () => {}],
      },
      "../../api/client": tab.client,
      "../../routes/administration-ui": administration,
      "../../routes/registration-data": {
        ...directory,
        useDirectory: () => ({ value: record, error: "", loading: false }),
      },
      "../../routes/administration-form": forms,
      "../workspace/ServiceDetailUI": {
        ServiceCard: "card",
        ServiceFacts: "facts",
      },
      "./CommercialFields": { __esModule: true, default: "commercial-fields" },
      "./PlatformPicker": { __esModule: true, default: "platform-picker" },
      "./platform-data": tab.load("features/platform/platform-data.ts"),
      "./platform.css": {},
    },
  );
  return {
    ...requests,
    renderDetail: () => {
      scope = "page";
      return isolated.page.render(requests.RegistrationRequestDetail);
    },
    renderEditor: (editor) => {
      scope = "editor";
      return isolated.editor.render(editor.type, editor.props);
    },
  };
}
function subscriptionRequest() {
  return {
    id: "request-1",
    reference: "DK-REQUEST-1",
    legalName: "Demo Vendor",
    taxCode: "123456789",
    contactName: "Demo Contact",
    contactEmail: "contact@example.test",
    interestedPlanName: null,
    createdAt: "2026-12-10T00:00:00.000Z",
    consentAt: "2026-12-10T00:00:00.000Z",
    consentVersion: "2026-12-v1",
    status: "PENDING",
    version: 1,
    original: {
      legalName: "Demo Vendor",
      taxCode: "123456789",
      address: "Demo address",
      contactName: "Demo Contact",
      contactEmail: "contact@example.test",
      email: "contact@example.test",
      phone: "0900000000",
      adminName: "Demo Admin",
      adminEmail: "admin@example.test",
    },
    verified: null,
    notes: null,
    reason: null,
    tenantId: null,
    contractId: null,
    invitationState: "NOT_REQUESTED",
    invitationUserId: null,
  };
}
const strings = (tree) => JSON.stringify(tree);
const submit = (fields) => ({ preventDefault() {}, currentTarget: { fields } });

test("saving registration verification updates the detail in place and shows success", async () => {
  const calls = [],
    record = subscriptionRequest(),
    { tab, host, administration, forms, directory } = setup(
      (url, options) => {
        const method = options.method ?? "GET";
        calls.push({
          url,
          method,
          body: options.body ? JSON.parse(options.body) : null,
        });
        if (method === "PATCH")
          return Response.json({
            ...record,
            status: "PROCESSING",
            version: 2,
            verified: calls.at(-1).body.verified,
            notes: calls.at(-1).body.notes,
          });
        return Response.json(record);
      },
      undefined,
      { id: "request-1" },
    ),
    requests = loadRegistrationRequests(
      { tab, host, administration, forms, directory },
      record,
    ),
    detail = requests.renderDetail(),
    editor = nodes(detail, (node) => node.type?.name === "RequestEditor")[0];
  assert.ok(editor);
  const renderEditor = () => requests.renderEditor(editor),
    save = nodes(
      renderEditor(),
      (node) =>
        node.type === "button" &&
        node.props.children === "Tiếp nhận / lưu xác minh",
    )[0];
  save.props.onClick();
  await settle();
  const updated = renderEditor();
  assert.deepEqual(
    calls.map((call) => call.method),
    ["PATCH"],
  );
  assert.equal(
    nodes(
      updated,
      (node) =>
        node.type?.name === "AdminDialog" &&
        node.props.title === "Tiếp nhận yêu cầu thành công",
    ).length,
    1,
  );
  assert.equal(
    nodes(
      updated,
      (node) =>
        node.type === "button" &&
        node.props.children === "Tiếp nhận / lưu xác minh",
    ).length,
    0,
  );
  assert.ok(
    nodes(updated, (node) => node.type === "badge").some(
      (node) => node.props.label === "Đang xác minh",
    ),
  );
});

test("rejecting a registration opens a styled reason dialog and submits without native prompts or reload", async () => {
  const calls = [],
    record = subscriptionRequest(),
    { tab, host, administration, forms, directory } = setup(
      (url, options) => {
        const method = options.method ?? "GET",
          body = options.body ? JSON.parse(options.body) : null;
        calls.push({ url, method, body });
        if (method === "POST")
          return Response.json({
            ...record,
            status: "REJECTED",
            version: 2,
            reason: body.reason,
          });
        return Response.json(record);
      },
      undefined,
      { id: "request-1" },
    ),
    requests = loadRegistrationRequests(
      { tab, host, administration, forms, directory },
      record,
    ),
    editor = nodes(
      requests.renderDetail(),
      (node) => node.type?.name === "RequestEditor",
    )[0],
    renderEditor = () => requests.renderEditor(editor);
  nodes(
    renderEditor(),
    (node) =>
      node.type === "button" && node.props.children === "Từ chối yêu cầu",
  )[0].props.onClick();
  let tree = renderEditor(),
    dialog = nodes(tree, (node) => node.type?.name === "AdminDialog")[0];
  assert.ok(dialog);
  assert.equal(dialog.props.className, "platform-rejection-dialog");
  let textarea = nodes(
    dialog.props.children,
    (node) => node.type === "textarea",
  )[0];
  assert.ok(textarea);
  assert.ok(
    nodes(
      dialog.props.children,
      (node) =>
        node.type === "button" && node.props.children === "Xác nhận từ chối",
    )[0].props.disabled,
  );
  textarea.props.onChange({
    target: { value: "Thông tin doanh nghiệp không chính xác." },
  });
  tree = renderEditor();
  dialog = nodes(tree, (node) => node.type?.name === "AdminDialog")[0];
  const confirm = nodes(
    dialog.props.children,
    (node) =>
      node.type === "button" && node.props.children === "Xác nhận từ chối",
  )[0];
  assert.equal(confirm.props.disabled, false);
  confirm.props.onClick();
  await settle();
  tree = renderEditor();
  assert.equal(calls.length, 1, JSON.stringify(tree));
  assert.deepEqual(
    calls.map((call) => call.method),
    ["POST"],
  );
  assert.equal(calls[0].body.reason, "Thông tin doanh nghiệp không chính xác.");
  assert.equal(
    nodes(
      tree,
      (node) =>
        node.type?.name === "AdminDialog" &&
        node.props.title === "Từ chối yêu cầu đăng ký",
    ).length,
    0,
  );
  assert.equal(
    nodes(
      tree,
      (node) =>
        node.type?.name === "AdminDialog" &&
        node.props.title === "Từ chối yêu cầu thành công",
    ).length,
    1,
  );
  assert.equal(
    nodes(
      tree,
      (node) =>
        node.type === "button" &&
        ["Tiếp nhận / lưu xác minh", "Từ chối yêu cầu"].includes(
          node.props.children,
        ),
    ).length,
    0,
  );
  assert.ok(
    nodes(tree, (node) => node.type === "badge").some(
      (node) => node.props.label === "Đã từ chối",
    ),
  );
});

test("contract numbers link to the detail route and detail reads the latest version with history", async () => {
  const requests = [];
  const contract = {
    id: "new-version",
    tenantId: "tenant-a",
    tenant: { name: "Doanh nghiệp A", code: "A" },
    number: "HD-01",
    revision: 2,
    status: "ACTIVE",
    plan: "BASIC",
    signedOn: "2026-11-01",
    startsOn: "2026-11-01",
    endsOn: "2026-12-01",
    createdAt: "2026-11-01T00:00:00Z",
    scope: "Bảo trì",
    platformRepresentative: "Đại diện A",
    vendorRepresentative: "Đại diện B",
  };
  const { tab, host, administration, forms, directory } = setup((url) => {
    requests.push(url);
    return Response.json([
      contract,
      { ...contract, id: "old-version", revision: 1 },
    ]);
  });
  const { ContractRows, TenantContractDetailPage } = tab.load(
    "routes/TenantContracts.tsx",
    {
      "../features/platform/CommercialFields": {
        __esModule: true,
        default: "commercial-fields",
      },
      "../features/platform/PlatformPages": {
        TenantSubscriptionOverview: "tenant-subscription",
      },
      "../features/platform/platform-data": tab.load(
        "features/platform/platform-data.ts",
      ),
      react: host.react,
      "react/jsx-runtime": host.jsx,
      "react-router-dom": {
        Link: "link",
        useParams: () => ({ tenantId: "tenant-a", contractId: "old-version" }),
      },
      "lucide-react": {
        Download: "icon",
        FileText: "icon",
        Paperclip: "icon",
        Plus: "icon",
      },
      "../api/client": tab.client,
      "../components/Badges": { StatusBadge: "badge" },
      "../features/workspace/ServiceDetailUI": {
        ServiceCard: "card",
        ServiceFacts: "facts",
      },
      "./administration-ui": { ...administration, Screen: "screen" },
      "./administration-form": forms,
      "./registration-data": directory,
      "./tenant-contract-data": tab.load("routes/tenant-contract-data.ts"),
    },
  );
  assert.equal(
    nodes(ContractRows({ rows: [contract] }), (n) => n.type === "link")[0].props
      .to,
    "/admin/tenants/tenant-a/contracts/new-version",
  );
  const route = TenantContractDetailPage();
  const render = () => host.render(route.type, route.props);
  render();
  await settle();
  const screen = render();
  assert.deepEqual(requests, [
    "/gateway/api/organization/tenants/tenant-a/contracts/old-version/history",
  ]);
  assert.equal(screen.props.title, "Hợp đồng HD-01");
  assert.equal(
    screen.props.back.to,
    "/admin/tenants/tenant-a#section=contracts",
  );
  assert.ok(
    nodes(screen, (n) => n.type === "strong").some(
      (n) => n.props.children.join("") === "Phiên bản 2",
    ),
  );
  assert.ok(
    nodes(screen, (n) => n.type === "summary").some((n) =>
      n.props.children.join("").startsWith("Phiên bản 1"),
    ),
  );
  assert.match(strings(screen), /Phạm vi dịch vụ/);
});

test("cancelling a Tenant Admin invitation confirms the target and reloads the list after removal", async () => {
  const requests = [];
  const invited = {
    id: "invited",
    fullName: "Quản trị viên mới",
    email: "invited@example.test",
    status: "INVITED",
  };
  const active = {
    id: "active",
    fullName: "Quản trị viên hiện tại",
    email: "active@example.test",
    status: "ACTIVE",
  };
  let accounts = [invited, active];
  const { tab, host, administration, forms, directory } = setup(
    (url, options) => {
      if (options.method === "DELETE") {
        requests.push(url);
        accounts = [active];
        return new Response(null, { status: 204 });
      }
      return Response.json({ items: accounts, total: accounts.length });
    },
  );
  const { PlatformTenantAdmins } = tab.load("routes/TenantProvisioning.tsx", {
    react: host.react,
    "react/jsx-runtime": host.jsx,
    "react-router-dom": { Link: "link" },
    "lucide-react": { KeyRound: "icon", MailPlus: "icon" },
    "../api/client": tab.client,
    "../components/Badges": { StatusBadge: "badge" },
    "../features/workspace/ServiceDetailUI": { ServiceCard: "section" },
    "./administration-ui": { ...administration, AdminDialog: "dialog" },
    "./administration-form": {
      ...forms,
      useMutation: () => ({
        busy: false,
        setMessage() {},
        run: (task) => task(),
      }),
    },
    "./registration-data": directory,
  });
  const render = () =>
    host.render(PlatformTenantAdmins, { tenantId: "tenant-a", enabled: true });
  const cancelButtons = (tree) =>
    nodes(
      tree,
      (n) => n.type === "button" && n.props.children === "Hủy lời mời",
    );
  render();
  await settle();
  const buttons = cancelButtons(render());
  assert.equal(buttons.length, 1);
  buttons[0].props.onClick();
  const [dialog] = nodes(
    render(),
    (n) => n.type?.name === "CancelInvitationDialog",
  );
  const content = dialog.type(dialog.props);
  assert.match(strings(content), /invited@example.test/);
  assert.equal(requests.length, 0);
  nodes(
    content,
    (n) => n.type === "button" && n.props.children === "Hủy lời mời",
  )[0].props.onClick();
  await settle();
  render();
  await settle();
  const updated = render();
  assert.deepEqual(requests, [
    "/gateway/api/identity/platform/tenants/tenant-a/admins/invited/invitation",
  ]);
  assert.doesNotMatch(strings(updated), /invited@example.test/);
  assert.match(strings(updated), /active@example.test/);
  assert.equal(cancelButtons(updated).length, 0);
});

test("tenant staff creation retries only branch assignment after an invited account is created", async () => {
  const calls = [];
  let created = 0;
  const { tab, host, administration, forms, formGlobals } = setup(
    (url, options) => {
      calls.push({ url, body: JSON.parse(options.body) });
      if (calls.length === 1)
        return Response.json({
          user: { id: "staff", email: "staff@example.test" },
        });
      if (calls.length === 2)
        return Response.json(
          { message: "Organization unavailable" },
          { status: 503 },
        );
      return Response.json({ userId: "staff" });
    },
  );
  const { default: StaffCreateDialog } = tab.load(
    "routes/StaffCreateDialog.tsx",
    {
      react: host.react,
      "react/jsx-runtime": host.jsx,
      "../api/client": tab.client,
      "../auth/session": tab.session,
      "../features/workspace/BranchManagement": {
        StaffBranchPicker: "branch-picker",
      },
      "../features/workspace/role-workspace": tab.load(
        "features/workspace/role-workspace.ts",
      ),
      "./administration-ui": administration,
      "./administration-form": forms,
      "./TenantProvisioning": { ActivationLink: "activation-link" },
    },
    formGlobals,
  );
  const fields = {
    email: "staff@example.test",
    fullName: "Nhân viên mới",
    role: "TECHNICIAN",
  };
  const render = () =>
    host.render(StaffCreateDialog, {
      close() {},
      onCreated() {
        created++;
      },
    });
  let tree = render();
  nodes(tree, (node) => node.type === "form")[0].props.onSubmit(submit(fields));
  assert.equal(calls.length, 0);
  nodes(tree, (node) => node.type === "branch-picker")[0].props.onSelect({
    id: "branch-a",
    code: "A",
    name: "Chi nhánh A",
    status: "ACTIVE",
  });
  tree = render();
  nodes(tree, (node) => node.type === "form")[0].props.onSubmit(submit(fields));
  await settle();
  tree = render();
  assert.match(strings(tree), /Hãy hoàn tất gán cơ sở/);
  nodes(tree, (node) => node.type === "form")[0].props.onSubmit(submit({}));
  await settle();
  assert.match(strings(render()), /Đã thêm nhân viên/);
  assert.equal(created, 1);
  assert.deepEqual(calls, [
    {
      url: "/gateway/api/identity/users",
      body: {
        email: fields.email,
        fullName: fields.fullName,
        userType: "TENANT_STAFF",
        roles: [fields.role],
      },
    },
    {
      url: "/gateway/api/organization/branches/branch-a/users",
      body: { userId: "staff", isPrimary: true },
    },
    {
      url: "/gateway/api/organization/branches/branch-a/users",
      body: { userId: "staff", isPrimary: true },
    },
  ]);
});

test("staff review keeps suspended accounts without a missing-branch filter", () => {
  const { host, pages } = setup(() => Response.json({ items: [], total: 0 }));
  const options = nodes(host.render(pages.UsersPage), n => n.type === "option");
  assert.ok(options.some(n => n.props.value === "suspended"));
  assert.ok(!options.some(n => n.props.value === "missing"));
});

test("warehouse shortcut preselects inventory staff only for the current invitation", () => {
  const { host, pages } = setup(
    () => Response.json({ items: [], total: 0 }),
    undefined,
    {},
    "?add=staff&staffRole=INVENTORY_STAFF",
  );
  const render = () => host.render(pages.UsersPage);
  const dialog = () =>
    nodes(render(), (n) => n.type === "staff-create-dialog")[0];
  assert.equal(dialog().props.defaultRole, "INVENTORY_STAFF");
  dialog().props.close();
  nodes(
    render().props.actions,
    (n) =>
      n.type === "button" &&
      strings(n.props.children).includes("Thêm nhân viên"),
  )[0].props.onClick();
  assert.equal(dialog().props.defaultRole, undefined);
  host.unmount();
});

test("tenant staff creation opens on the users list and refreshes the current filter when a user is created", async () => {
  const paths = [];
  const { host, pages, navigations } = setup((url) => {
    paths.push(url);
    return Response.json({ items: [], total: 0 });
  });
  const render = () => host.render(pages.UsersPage);
  const toolbar = nodes(render(), (n) => n.type === "table-toolbar")[0];
  toolbar.props.onQuery("Phan");
  const action = (label) =>
    nodes(
      render().props.actions,
      (n) => n.type === "button" && strings(n.props.children).includes(label),
    )[0];
  action("Lời mời nhân viên").props.onClick();
  const [invitations] = nodes(render(), (n) => n.type === "staff-invitations");
  assert.ok(invitations);
  invitations.props.close();
  action("Thêm nhân viên").props.onClick();
  const dialog = nodes(render(), (n) => n.type === "staff-create-dialog")[0];
  assert.ok(dialog);
  dialog.props.onCreated();
  render();
  await settle();
  assert.equal(
    new URL(paths.at(-1), "https://example.test").searchParams.get("q"),
    "Phan",
  );
  dialog.props.close();
  assert.equal(
    nodes(render(), (n) => n.type === "staff-create-dialog").length,
    0,
  );
  assert.deepEqual(navigations, []);
});

test("Customer Admin manages Customer Users without offering staff roles or managing other Customer Admins", async () => {
  const profile = {
    id: "ca",
    tenantId: "tenant-a",
    customerId: "customer-a",
    roles: ["CUSTOMER_ADMIN"],
    userType: "CUSTOMER",
  };
  const { host, pages } = setup(
    async () =>
      Response.json({
        items: [
          {
            id: "ca",
            fullName: "Me",
            email: "me@local",
            roles: ["CUSTOMER_ADMIN"],
            userType: "CUSTOMER",
            status: "ACTIVE",
          },
          {
            id: "peer",
            fullName: "Peer admin",
            email: "peer@local",
            roles: ["CUSTOMER_ADMIN"],
            userType: "CUSTOMER",
            status: "ACTIVE",
          },
          {
            id: "user",
            fullName: "Member",
            email: "member@local",
            roles: ["CUSTOMER_USER"],
            userType: "CUSTOMER",
            status: "ACTIVE",
          },
        ],
        total: 3,
      }),
    profile,
  );
  host.render(pages.UsersPage);
  await settle();
  const tree = host.render(pages.UsersPage);
  const managementButtons = nodes(
    tree,
    (n) => n.type === "button" && n.props["aria-haspopup"] === "dialog",
  );
  assert.equal(managementButtons.length, 1);
  managementButtons[0].props.onClick();
  const [dialog] = nodes(
    host.render(pages.UsersPage),
    (n) => n.type === "user-management",
  );
  assert.equal(dialog.props.user.id, "user");
  assert.equal(dialog.props.canAssignRoles, false);
  assert.equal(dialog.props.canAssignBranch, false);
  assert.ok(strings(tree).includes("/portal/users/invite"));
  assert.ok(strings(tree).includes("Người dùng khách hàng"));
});

test("legacy mock flags cannot redirect application data to Prism", () => {
  const tab = webTab(() => {}, {
    VITE_M1_API_MODE: "mock",
    VITE_GATEWAY_API_URL: "/edge",
    VITE_ORGANIZATION_API_URL: "/mock/organization",
  });
  assert.equal(tab.config.isMockMode, false);
  assert.equal(tab.config.bases.organization, "/edge/api/organization");
  assert.equal(tab.config.bases.asset, "/edge/api/assets");
  assert.equal(tab.config.bases.requests, "/edge/api");
});

test("tenant list combines server search and status, preserves filters while paging and resets both", async () => {
  const calls = [];
  const query = () =>
    new URL(calls.at(-1), "https://example.test").searchParams;
  const { host, pages } = setup((url) => {
    calls.push(url);
    return Response.json({
      items: [
        {
          id: "real",
          code: "REAL",
          name: "Tenant thật",
          plan: "BASIC",
          status: "ACTIVE",
        },
      ],
      total: 22,
    });
  });
  host.render(pages.TenantListPage);
  await settle();
  let tree = host.render(pages.TenantListPage);
  assert.match(strings(tree), /Tenant thật/);
  nodes(tree, (n) => n.type === "table-toolbar")[0].props.onQuery("Tên & mã");
  host.render(pages.TenantListPage);
  await settle();
  tree = host.render(pages.TenantListPage);
  assert.equal(query().get("q"), "Tên & mã");
  nodes(tree, (n) => n.type === "select")[0].props.onChange({
    target: { value: "ACTIVE" },
  });
  host.render(pages.TenantListPage);
  await settle();
  tree = host.render(pages.TenantListPage);
  assert.equal(query().get("status"), "ACTIVE");
  nodes(tree, (n) => n.type === "directory-pagination")[0].props.onChange(2);
  host.render(pages.TenantListPage);
  await settle();
  assert.equal(query().get("page"), "2");
  assert.equal(query().get("status"), "ACTIVE");
  assert.equal(query().get("q"), "Tên & mã");
  tree = host.render(pages.TenantListPage);
  nodes(tree, (n) => n.type === "table-toolbar")[0].props.onReset();
  host.render(pages.TenantListPage);
  await settle();
  assert.equal(query().get("page"), "1");
  assert.equal(query().get("q"), "");
  assert.equal(query().has("status"), false);
});

test("tenant creation saves Organization fields, then invites the initial administrator through Identity", async () => {
  const calls = [];
  const { host, pages, navigations } = setup((url, options) => {
    calls.push({ url, options });
    return Response.json({ id: "created-tenant" });
  });
  const tree = host.render(pages.TenantCreatePage);
  nodes(tree, (n) => n.type === "form")[0].props.onSubmit(
    submit({
      code: " REAL ",
      name: " Công ty ",
      plan: "",
      adminFullName: " Nguyễn Minh Anh ",
      adminEmail: " qa@example.test ",
      adminPhone: "0901234567",
    }),
  );
  await settle();
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "/gateway/api/organization/tenants");
  assert.equal(calls[0].options.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    code: "REAL",
    name: "Công ty",
  });
  assert.equal(
    calls[1].url,
    "/gateway/api/identity/platform/tenants/created-tenant/admins",
  );
  assert.equal(calls[1].options.method, "POST");
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    fullName: "Nguyễn Minh Anh",
    email: "qa@example.test",
    phone: "0901234567",
  });
  assert.deepEqual(navigations, [
    "/admin/tenants/created-tenant#section=admins",
  ]);
});

test("missing tenant renders error and no detail/form for a fallback tenant", async () => {
  const { host, pages } = setup(
    () => Response.json({ message: "Tenant not found" }, { status: 404 }),
    undefined,
    { id: "missing" },
  );
  host.render(pages.TenantDetailPage);
  await settle();
  const tree = host.render(pages.TenantDetailPage);
  assert.match(strings(tree), /404.*Tenant not found/);
  assert.equal(nodes(tree, (n) => n.type === "form").length, 0);
});

test("customer company page reads only the signed-in company and offers no editing", async () => {
  const calls = [];
  const { host, pages } = setup(
    (url) => {
      calls.push(url);
      return Response.json({
        id: "customer-a",
        name: "An Phúc",
        code: "AP",
        status: "ACTIVE",
        email: "ADMIN@example.com",
      });
    },
    {
      id: "admin",
      fullName: "Nguyễn Văn An",
      email: "admin@example.com",
      customerId: "customer-a",
      roles: ["CUSTOMER_ADMIN"],
      userType: "CUSTOMER",
    },
  );
  host.render(pages.PortalCompanyPage);
  await settle();
  const tree = host.render(pages.PortalCompanyPage);
  assert.ok(calls[0].endsWith("/customers/customer-a"));
  const profile = nodes(
    tree,
    (n) => n.type === "section" && n.props.className === "branch-profile",
  )[0];
  assert.equal(
    nodes(profile, (n) => n.type === "h2")[0].props.children,
    "An Phúc",
  );
  assert.equal(nodes(profile, (n) => n.type === "dd")[0].props.children, "AP");
  assert.equal(nodes(profile, (n) => n.type === "dl").length, 1);
  assert.equal(
    nodes(profile, (n) => n.props?.to === "/portal/locations").length,
    1,
  );
  assert.equal(
    nodes(tree, (n) => n.props?.className === "portal-manager-name")[0].props
      .children,
    "Nguyễn Văn An",
  );
  assert.equal(
    nodes(tree, (n) => n.props?.className === "portal-manager-email")[0].props
      .children,
    "admin@example.com",
  );
  assert.equal(nodes(tree, (n) => n.type === "button").length, 0);
});

test("tenant admins use the shared company profile and staff-only links", async () => {
  const calls = [];
  const { host, pages } = setup((url) => {
    calls.push(url);
    return Response.json({
      id: "tenant-a", code: "TA", name: "Thiết bị An Phúc", status: "ACTIVE",
      legalName: "Công ty Thiết bị An Phúc", contactName: "Nguyễn An",
    });
  });
  host.render(pages.PortalCompanyPage);
  await settle();
  const tree = host.render(pages.PortalCompanyPage);
  assert.ok(calls[0].endsWith("/staff/me/company/profile"));
  assert.equal(nodes(tree, n => n.props?.className === "branch-profile").length, 1);
  assert.match(strings(tree), /Công ty Thiết bị An Phúc/);
  assert.match(strings(tree), /Nguyễn An/);
  assert.equal(nodes(tree, n => n.props?.to === "/app/profile").length, 1);
  assert.equal(nodes(tree, n => n.props?.to === "/app/organization/branches").length, 1);
  assert.equal(nodes(tree, n => n.props?.to?.startsWith("/portal/")).length, 0);
});

test("portal site reads use current customer; switching session hides old data immediately", async () => {
  const calls = [],
    profile = {
      id: "customer",
      tenantId: "tenant",
      customerId: "customer-a",
      roles: ["CUSTOMER_USER"],
      userType: "CUSTOMER",
    };
  const { tab, host, pages } = setup((url) => {
    calls.push(url);
    return Response.json([{ id: "site-a", name: "Site riêng A" }]);
  }, profile);
  host.render(pages.PortalLocationsPage);
  await settle();
  assert.match(strings(host.render(pages.PortalLocationsPage)), /Site riêng A/);
  tab.changeSession();
  profile.customerId = "customer-b";
  assert.doesNotMatch(
    strings(host.render(pages.PortalLocationsPage)),
    /Site riêng A/,
  );
  assert.ok(calls[0].endsWith("/customers/customer-a/branch-directory"));
  assert.ok(calls[1].endsWith("/customers/customer-b/branch-directory"));
});

test("site detail keeps the manager in one place and moves site fields into the information tab", async () => {
  const profile = {
    id: "owner",
    customerId: "c",
    roles: ["CUSTOMER_ADMIN"],
    userType: "CUSTOMER",
  };
  const site = {
    id: "a",
    name: "Đà Nẵng",
    code: "AP-DN",
    address: "124 Hải Phòng",
    status: "ACTIVE",
  };
  const { host, pages } = setup(() => Response.json([site]), profile, {
    siteId: site.id,
  });
  host.render(pages.PortalBranchDetailPage);
  await settle();
  const tree = host.render(pages.PortalBranchDetailPage);
  assert.equal(tree.props.description, undefined);
  assert.equal(nodes(tree, (n) => n.type === "site-accounts").length, 1);
  const tabs = nodes(tree, (n) => n.type === "sections")[0].props.items;
  assert.equal(
    tabs.find((t) => t.key === "users").content.type,
    pages.UsersPage,
  );
  const info = tabs.find((t) => t.key === "information").content;
  const fields = strings(info.type(info.props));
  assert.match(fields, /AP-DN/);
  assert.match(fields, /124 Hải Phòng/);
  assert.match(fields, /Chỉnh sửa thông tin/);
});

test("site directory combines the status dropdown with search and resets both", async () => {
  const { host, pages } = setup(
    () =>
      Response.json([
        { id: "a", name: "Site A", status: "ACTIVE" },
        { id: "b", name: "Site B", status: "INACTIVE" },
        { id: "c", name: "Site C", status: "INACTIVE" },
      ]),
    {
      customerId: "customer-a",
      roles: ["CUSTOMER_ADMIN"],
      userType: "CUSTOMER",
    },
  );
  const render = () => host.render(pages.PortalLocationsPage);
  render();
  await settle();
  const toolbar = nodes(render(), (n) => n.type === "table-toolbar")[0];
  const rows = () =>
    nodes(render(), (n) => n.type === "tbody")[0].props.children.map(
      (row) => row.props.site.name,
    );
  nodes(toolbar, (n) => n.type === "select")[0].props.onChange({
    target: { value: "INACTIVE" },
  });
  assert.deepEqual(rows(), ["Site B", "Site C"]);
  toolbar.props.onQuery("Site B");
  assert.deepEqual(rows(), ["Site B"]);
  toolbar.props.onReset();
  assert.deepEqual(rows(), ["Site A", "Site B", "Site C"]);
});

test("customer without membership makes no customer-directory request", async () => {
  let calls = 0;
  const { host, pages } = setup(
    () => {
      calls++;
      return Response.json([]);
    },
    {
      id: "customer",
      customerId: null,
      userType: "CUSTOMER",
      roles: ["CUSTOMER_USER"],
    },
  );
  const tree = host.render(pages.PortalLocationsPage);
  await settle();
  assert.equal(calls, 0);
  assert.match(strings(tree), /chưa được liên kết/);
});

test("users page keeps the action column when only the signed-in administrator is listed", async () => {
  const { host, pages } = setup(() =>
    Response.json({
      items: [
        {
          id: "admin",
          fullName: "Self",
          email: "a@example.test",
          roles: ["TENANT_ADMIN"],
          status: "ACTIVE",
        },
      ],
      total: 1,
    }),
  );
  host.render(pages.UsersPage);
  await settle();
  const tree = host.render(pages.UsersPage);
  assert.match(strings(tree), /Thao tác/);
  assert.match(strings(tree), /—/);
  assert.equal(
    nodes(
      tree,
      (n) => n.type === "button" && n.props["aria-haspopup"] === "dialog",
    ).length,
    0,
  );
});

test("users page opens one management panel for authorized accounts and refreshes after a status change", async () => {
  const calls = [];
  const fetch = (url, options) => {
    calls.push({ url, options });
    if (options.method === "POST") return Response.json({});
    if (url.endsWith("/roles")) return Response.json({ items: [] });
    return Response.json({
      items: [
        {
          id: "admin",
          fullName: "Self",
          email: "a@example.test",
          roles: ["TENANT_ADMIN"],
          status: "ACTIVE",
        },
        {
          id: "protected",
          fullName: "Protected",
          email: "b@example.test",
          roles: ["TENANT_ADMIN"],
          status: "ACTIVE",
        },
        {
          id: "tech",
          fullName: "Technician",
          email: "c@example.test",
          roles: ["TECHNICIAN"],
          userType: "TENANT_STAFF",
          status: "ACTIVE",
        },
      ],
      total: 3,
    });
  };
  const { host, pages } = setup(fetch);
  host.render(pages.UsersPage);
  await settle();
  const tree = host.render(pages.UsersPage);
  const buttons = nodes(
    tree,
    (n) => n.type === "button" && n.props["aria-haspopup"] === "dialog",
  );
  assert.equal(buttons.length, 1);
  buttons[0].props.onClick();
  const [dialog] = nodes(
    host.render(pages.UsersPage),
    (n) => n.type === "user-management",
  );
  assert.equal(dialog.props.user.id, "tech");
  assert.equal(dialog.props.canAssignRoles, true);
  assert.equal(dialog.props.canAssignBranch, true);
  assert.equal(dialog.props.canReissuePassword, true);
  const panel = setup(fetch);
  const directory = panel.tab.load("routes/registration-data.ts", {
    react: panel.host.react,
    "../api/client": panel.tab.client,
    "../auth/session": panel.tab.session,
  });
  const { default: UserManagement } = panel.tab.load(
    "routes/UserManagement.tsx",
    {
      "react-router-dom": { Link: "a" },
      react: panel.host.react,
      "react/jsx-runtime": panel.host.jsx,
      "lucide-react": {
        Building2: "icon",
        KeyRound: "icon",
        LockKeyhole: "icon",
        ShieldCheck: "icon",
      },
      "../api/client": panel.tab.client,
      "../components/Badges": { StatusBadge: "badge" },
      "../features/workspace/BranchManagement": {
        StaffBranchAssignment: "staff-branch-assignment",
      },
      "../features/workspace/role-workspace": panel.tab.load(
        "features/workspace/role-workspace.ts",
      ),
      "./administration-ui": panel.administration,
      "./administration-form": panel.forms,
      "./registration-data": directory,
    },
  );
  const management = panel.host.render(UserManagement, dialog.props);
  nodes(
    management,
    (n) =>
      n.type === "button" && n.props["aria-controls"]?.endsWith("-password"),
  )[0].props.onClick();
  const passwordPanel = panel.host.render(UserManagement, dialog.props);
  nodes(
    passwordPanel,
    (n) => n.type === "button" && strings(n).includes("Cấp lại mật khẩu"),
  )[0].props.onClick();
  await settle();
  assert.ok(
    calls.some(
      (c) =>
        c.options.method === "POST" &&
        c.url === "/gateway/api/identity/users/tech/password-reissue",
    ),
  );
  assert.match(
    strings(panel.host.render(UserManagement, dialog.props)),
    /Đã xếp hàng gửi mật khẩu tạm/,
  );
  nodes(
    management,
    (n) => n.type === "button" && n.props["aria-controls"]?.endsWith("-status"),
  )[0].props.onClick();
  const statusPanel = panel.host.render(UserManagement, dialog.props);
  nodes(
    statusPanel,
    (n) => n.type === "button" && n.props.children === "Tạm khóa",
  )[0].props.onClick();
  await settle();
  assert.equal(
    calls.some((c) => c.options.method === "POST" && c.url.endsWith("/status")),
    false,
  );
  const confirmation = panel.host.render(UserManagement, dialog.props);
  nodes(
    confirmation,
    (n) => n.type === "button" && n.props.children === "Tiếp tục khóa",
  )[0].props.onClick();
  await settle();
  const post = calls.find(
    (c) => c.options.method === "POST" && c.url.endsWith("/status"),
  );
  assert.equal(post.url, "/gateway/api/identity/users/tech/status");
  assert.deepEqual(JSON.parse(post.options.body), { status: "SUSPENDED" });
  assert.equal(
    nodes(
      panel.host.render(UserManagement, dialog.props),
      (n) => n.type === "button" && n.props.children === "Mở khóa",
    ).length,
    1,
  );
  host.render(pages.UsersPage);
  await settle();
  assert.equal(calls.filter((c) => c.url.includes("/users?")).length, 2);
});

test("runtime route tree has no sample data provider or sample page imports", () => {
  const source = readFileSync(
    new URL("../src/App.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /from ['"].*sample\/(pages|state|data|services)/);
  assert.doesNotMatch(source, /AppStoreProvider|SampleDashboard|SampleTenant/);
});

test("double submit before React rerenders sends only one tenant creation", async () => {
  let resolve,
    calls = 0;
  const { host, pages } = setup((url) => {
    if (!url.endsWith("/organization/tenants"))
      return Response.json({ user: { id: "new-admin" } });
    calls++;
    return new Promise((yes) => {
      resolve = yes;
    });
  });
  const tree = host.render(pages.TenantCreatePage);
  const form = nodes(tree, (n) => n.type === "form")[0];
  const input = {
    code: "TEST",
    name: "Test",
    plan: "",
    adminFullName: "Test Admin",
    adminEmail: "qa@example.test",
  };
  form.props.onSubmit(submit(input));
  form.props.onSubmit(submit(input));
  assert.equal(calls, 1);
  resolve(Response.json({ id: "created" }));
  await settle();
});

test("saved verification stays received on reopen and supports explicit edit/save/cancel with the latest version", async () => {
  const calls = [],
    record = {
      ...subscriptionRequest(),
      status: "PROCESSING",
      version: 5,
      verified: { ...subscriptionRequest().original },
      notes: "Đã liên hệ.",
    };
  const context = setup((_url, options) => {
    const body = JSON.parse(options.body);
    calls.push(body);
    return Response.json({
      ...record,
      version: 6,
      verified: body.verified,
      notes: body.notes,
    });
  });
  const requests = loadRegistrationRequests(context, record),
    editor = nodes(
      requests.renderDetail(),
      (n) => n.type?.name === "RequestEditor",
    )[0],
    render = () => requests.renderEditor(editor);
  let tree = render();
  assert.equal(
    nodes(
      tree,
      (n) =>
        n.type === "button" && n.props.children === "Tiếp nhận / lưu xác minh",
    ).length,
    0,
  );
  assert.equal(
    nodes(tree, (n) => n.props?.name === "verified-legalName").length,
    0,
  );
  nodes(
    tree,
    (n) => n.type === "button" && n.props.children === "Chỉnh sửa bản xác minh",
  )[0].props.onClick();
  tree = render();
  nodes(tree, (n) => n.props?.name === "verified-legalName")[0].props.onChange(
    "Tên chưa lưu",
  );
  tree = render();
  assert.equal(
    nodes(
      tree,
      (n) =>
        n.type === "button" && n.props.children === "Phê duyệt và cấp quyền",
    )[0].props.disabled,
    true,
  );
  nodes(
    tree,
    (n) => n.type === "button" && n.props.children === "Hủy chỉnh sửa",
  )[0].props.onClick();
  tree = render();
  nodes(
    tree,
    (n) => n.type === "button" && n.props.children === "Chỉnh sửa bản xác minh",
  )[0].props.onClick();
  tree = render();
  assert.equal(
    nodes(tree, (n) => n.props?.name === "verified-legalName")[0].props.value,
    record.verified.legalName,
  );
  nodes(tree, (n) => n.props?.name === "verified-legalName")[0].props.onChange(
    "Tên đã xác minh",
  );
  tree = render();
  nodes(
    tree,
    (n) => n.type === "button" && n.props.children === "Lưu thay đổi xác minh",
  )[0].props.onClick();
  await settle();
  tree = render();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].version, 5);
  assert.equal(calls[0].verified.legalName, "Tên đã xác minh");
  const dialog = nodes(
    tree,
    (n) =>
      n.type?.name === "AdminDialog" &&
      n.props.title === "Lưu thay đổi xác minh thành công",
  )[0];
  assert.ok(dialog);
  nodes(
    dialog.props.children,
    (n) => n.type === "button" && n.props.children === "Đã hiểu",
  )[0].props.onClick();
  tree = render();
  assert.equal(nodes(tree, (n) => n.type?.name === "AdminDialog").length, 0);
  assert.equal(
    nodes(
      tree,
      (n) =>
        n.type === "button" && n.props.children === "Tiếp nhận / lưu xác minh",
    ).length,
    0,
  );
});
test("failed verification leaves the receive action available and never opens a success dialog", async () => {
  const record = subscriptionRequest(),
    context = setup(async () =>
      Response.json({ message: "Xung đột phiên bản" }, { status: 409 }),
    );
  const requests = loadRegistrationRequests(context, record),
    editor = nodes(
      requests.renderDetail(),
      (n) => n.type?.name === "RequestEditor",
    )[0],
    render = () => requests.renderEditor(editor);
  nodes(
    render(),
    (n) =>
      n.type === "button" && n.props.children === "Tiếp nhận / lưu xác minh",
  )[0].props.onClick();
  await settle();
  const tree = render();
  assert.equal(nodes(tree, (n) => n.type?.name === "AdminDialog").length, 0);
  assert.equal(
    nodes(
      tree,
      (n) =>
        n.type === "button" && n.props.children === "Tiếp nhận / lưu xác minh",
    ).length,
    1,
  );
});
test("a rejected record remains terminal on reopen, without receive, edit or rejection actions", () => {
  const record = {
      ...subscriptionRequest(),
      status: "REJECTED",
      reason: "Không phù hợp.",
      version: 2,
    },
    context = setup(async () => Response.json(record));
  const requests = loadRegistrationRequests(context, record),
    editor = nodes(
      requests.renderDetail(),
      (n) => n.type?.name === "RequestEditor",
    )[0],
    tree = requests.renderEditor(editor);
  assert.equal(
    nodes(
      tree,
      (n) =>
        n.type === "button" &&
        [
          "Tiếp nhận / lưu xác minh",
          "Chỉnh sửa bản xác minh",
          "Từ chối yêu cầu",
        ].includes(n.props.children),
    ).length,
    0,
  );
  assert.equal(nodes(tree, (n) => n.type?.name === "AdminDialog").length, 0);
});
test("failed rejection retains its reason dialog without opening a success dialog", async () => {
  const record = subscriptionRequest(),
    context = setup(async () =>
      Response.json({ message: "Không lưu được" }, { status: 500 }),
    );
  const requests = loadRegistrationRequests(context, record),
    editor = nodes(
      requests.renderDetail(),
      (n) => n.type?.name === "RequestEditor",
    )[0],
    render = () => requests.renderEditor(editor);
  nodes(
    render(),
    (n) => n.type === "button" && n.props.children === "Từ chối yêu cầu",
  )[0].props.onClick();
  let tree = render(),
    dialog = nodes(tree, (n) => n.type?.name === "AdminDialog")[0];
  nodes(dialog.props.children, (n) => n.type === "textarea")[0].props.onChange({
    target: { value: "Lý do cần giữ lại" },
  });
  tree = render();
  dialog = nodes(tree, (n) => n.type?.name === "AdminDialog")[0];
  nodes(
    dialog.props.children,
    (n) => n.type === "button" && n.props.children === "Xác nhận từ chối",
  )[0].props.onClick();
  await settle();
  tree = render();
  assert.equal(
    nodes(
      tree,
      (n) =>
        n.type?.name === "AdminDialog" &&
        n.props.title === "Từ chối yêu cầu thành công",
    ).length,
    0,
  );
  dialog = nodes(
    tree,
    (n) =>
      n.type?.name === "AdminDialog" &&
      n.props.title === "Từ chối yêu cầu đăng ký",
  )[0];
  assert.ok(dialog);
  assert.equal(
    nodes(dialog.props.children, (n) => n.type === "textarea")[0].props.value,
    "Lý do cần giữ lại",
  );
});
test("tenant list embeds contract counts and details without per-tenant reads or false empty states", async () => {
  const calls = [],
    recent = [
      {
        id: "contract-1",
        number: "HD-001",
        revision: 2,
        status: "ACTIVE",
        startsOn: "2026-01-01",
        endsOn: "2026-12-31",
      },
      {
        id: "contract-2",
        number: "HD-002",
        revision: 1,
        status: "UPCOMING",
        startsOn: "2027-01-01",
        endsOn: "2027-12-31",
      },
    ];
  const tenant = (id, summary) => ({
    id,
    name: id,
    code: id,
    plan: "BASIC",
    status: "ACTIVE",
    createdAt: "2026-01-01",
    contractSummary: summary,
  });
  const { host, pages } = setup(async (url) => {
    calls.push(url);
    return Response.json({
      items: [
        tenant("tenant-a", { total: 3, recent }),
        tenant("tenant-b", { total: 0, recent: [] }),
        tenant("tenant-c", undefined),
      ],
      total: 3,
      page: 1,
      pageSize: 20,
    });
  });
  host.render(pages.TenantListPage);
  await settle();
  const tree = host.render(pages.TenantListPage);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes("/tenants?"));
  assert.ok(
    nodes(tree, (n) => n.type === "th" && n.props.children === "Hợp đồng")
      .length,
  );
  assert.ok(
    nodes(
      tree,
      (n) =>
        n.type === "link" &&
        n.props.to === "/admin/tenants/tenant-a/contracts/contract-1",
    ).length,
  );
  assert.ok(
    nodes(
      tree,
      (n) =>
        n.type === "link" &&
        n.props.to === "/admin/tenants/tenant-a#section=contracts",
    ).length,
  );
  assert.ok(strings(tree).includes("Chưa có hợp đồng"));
  assert.ok(strings(tree).includes("Chưa tải được thông tin hợp đồng"));
  assert.equal(
    nodes(tree, (n) => n.type === "link" && n.props.to === "/admin/contracts")
      .length,
    0,
  );
});

test("customer directory groups a multi-site employee under each assigned site", async () => {
  const profile = {
    id: "admin",
    customerId: "c",
    roles: ["CUSTOMER_ADMIN"],
    userType: "CUSTOMER",
  };
  const { host, pages } = setup(
    () =>
      Response.json({
        sites: [
          { id: "a", name: "Hà Nội" },
          { id: "b", name: "Đà Nẵng" },
        ],
        items: [
          {
            id: "u",
            fullName: "An",
            email: "an@example.test",
            userType: "CUSTOMER",
            status: "ACTIVE",
            roles: ["CUSTOMER_USER"],
            sites: [
              { customerSiteId: "a", id: "1" },
              { customerSiteId: "b", id: "2" },
            ],
          },
        ],
      }),
    profile,
  );
  host.render(pages.UsersPage);
  await settle();
  const tree = host.render(pages.UsersPage);
  assert.equal(nodes(tree, (n) => n.type === "tr").length, 3);
  assert.doesNotMatch(strings(tree), /Quyền theo cơ sở/);
});

test("manager sees read-only information before equipment and personnel for the assigned site", async () => {
  const profile = {
    id: "m",
    customerId: "c",
    customerSiteId: "a",
    roles: ["CUSTOMER_SITE_MANAGER"],
    userType: "CUSTOMER",
  };
  const { host, pages } = setup(
    () => Response.json({ id: "a", name: "Đà Nẵng", status: "ACTIVE" }),
    profile,
  );
  host.render(pages.ManagedSitePage);
  await settle();
  const tree = host.render(pages.ManagedSitePage);
  const tabs = nodes(tree, (n) => n.type === "sections")[0].props.items;
  assert.deepEqual(
    Array.from(tabs, (t) => t.label),
    ["Thông tin cơ sở", "Địa điểm & thiết bị", "Nhân sự"],
  );
  const info = tabs[0].content;
  const view = info.type(info.props);
  assert.match(strings(view), /Đà Nẵng/);
  assert.equal(nodes(view, (n) => n.type === "button").length, 0);
  const panel = tabs[1].content;
  const child = hooks();
  Object.assign(host.react, child.react);
  const equipment = child.render(panel.type, panel.props);
  const card = nodes(
    equipment,
    (n) => n.props.title === "Địa điểm đặt thiết bị",
  )[0];
  assert.equal(card.props.actions.type, "locations");
  assert.equal(card.props.actions.props.siteId, "a");
  assert.equal(
    nodes(equipment, (n) => n.type === "equipment-directory")[0].props.site.id,
    "a",
  );
  assert.equal(
    nodes(equipment, (n) => n.type === "site-location-contents")[0].props
      .siteId,
    "a",
  );
  assert.equal(tabs[2].content.type, pages.UsersPage);
  assert.equal(tabs[2].content.props.site.id, "a");
});

test("manager QR report opens the equipment tab instead of the default profile", async () => {
  const profile = {
    id: "m",
    customerId: "c",
    customerSiteId: "a",
    roles: ["CUSTOMER_SITE_MANAGER"],
    userType: "CUSTOMER",
  };
  const { host, pages } = setup(
    () => Response.json({ id: "a", name: "Đà Nẵng", status: "ACTIVE" }),
    profile,
    {},
    "?equipment=eq&report=1",
  );
  host.render(pages.ManagedSitePage);
  await settle();
  const tree = host.render(pages.ManagedSitePage);
  const sections = nodes(tree, (n) => n.type === "sections")[0].props;
  assert.equal(sections.initialKey, "equipment");
  const panel = sections.items[1].content;
  const child = hooks();
  Object.assign(host.react, child.react);
  const detail = child.render(panel.type, panel.props);
  assert.equal(detail.type, "site-equipment");
  assert.equal(detail.props.id, "eq");
});

test("site manager only has site invitation and removal, without company account management", async () => {
  const profile = {
    id: "m",
    customerId: "c",
    customerSiteId: "a",
    roles: ["CUSTOMER_SITE_MANAGER"],
    userType: "CUSTOMER",
  };
  const { host, pages } = setup(
    () =>
      Response.json({
        sites: [{ id: "a", name: "Hà Nội", status: "ACTIVE" }],
        items: [
          {
            id: "u",
            fullName: "An",
            email: "an@example.test",
            userType: "CUSTOMER",
            status: "ACTIVE",
            roles: ["CUSTOMER_USER"],
            sites: [{ customerSiteId: "a", id: "1" }],
          },
        ],
      }),
    profile,
  );
  host.render(pages.UsersPage);
  await settle();
  const tree = host.render(pages.UsersPage);
  assert.match(strings(tree), /Mời nhân viên/);
  assert.doesNotMatch(strings(tree), /Gỡ khỏi cơ sở|Tất cả cơ sở|Gán quản lý/);
  nodes(tree, (n) => n.props["aria-label"] === "Quản lý An")[0].props.onClick();
  const dialog = nodes(
    host.render(pages.UsersPage),
    (n) => n.props.siteOnly,
  )[0];
  assert.equal(typeof dialog.props.membership.remove, "function");
});

test("customer admin can replace the site manager from personnel", async () => {
  const profile = {
    id: "admin",
    customerId: "c",
    roles: ["CUSTOMER_ADMIN"],
    userType: "CUSTOMER",
  };
  const { host, pages } = setup(
    () =>
      Response.json({
        sites: [{ id: "a", name: "Hà Nội", status: "ACTIVE" }],
        items: [
          {
            id: "m",
            fullName: "Minh",
            email: "minh@example.test",
            userType: "CUSTOMER",
            status: "ACTIVE",
            roles: ["CUSTOMER_SITE_MANAGER"],
            sites: [{ customerSiteId: "a", id: null }],
          },
        ],
      }),
    profile,
  );
  host.render(pages.UsersPage);
  await settle();
  const tree = host.render(pages.UsersPage);
  assert.match(strings(tree), /Gán quản lý/);
  nodes(
    tree,
    (n) => n.props["aria-label"] === "Quản lý Minh",
  )[0].props.onClick();
  const panel = nodes(
    host.render(pages.UsersPage),
    (n) => n.type === "site-accounts",
  )[0];
  assert.equal(panel.props.manage.userId, "m");
  panel.props.manage.replace();
  const invite = nodes(
    host.render(pages.UsersPage),
    (n) => n.type === "manager-invite",
  )[0];
  assert.equal(invite.props.initial, "a");
  assert.equal(invite.props.personnel[0].id, "m");
});

test("branch personnel shares the people table, scopes assignments and manages a single employee", async () => {
  const branch = { id: "b1", name: "Đà Nẵng", status: "ACTIVE" };
  const calls = [];
  const { host, pages } = setup((url) => {
    calls.push(url);
    if (url.endsWith("/branches/b1/users"))
      return Response.json([{ userId: "tech", isPrimary: false }]);
    return Response.json(["tech", "other"].map(id => ({
      id, fullName: id, email: id + "@example.test", roles: ["TECHNICIAN"],
      userType: "TENANT_STAFF", status: "ACTIVE",
    })));
  });
  const render = () => host.render(pages.UsersPage, { branch });
  render();
  await settle();
  const table = render();
  assert.equal(calls.length, 2);
  assert.ok(calls.some(url => url.endsWith("/branches/review/staff")));
  assert.match(strings(table), /Cơ sở bổ sung/);
  assert.doesNotMatch(strings(table), /Gỡ phân công|Hồ sơ nhân viên/);
  const toolbar = nodes(table, n => n.type === "table-toolbar")[0];
  assert.match(strings(toolbar.props.actions), /Thêm nhân viên/);
  const manage = nodes(table, n => n.props?.["aria-label"]?.startsWith("Quản lý "));
  assert.equal(manage.length, 1);
  manage[0].props.onClick();
  const dialog = nodes(render(), n => n.type === "user-management")[0];
  assert.equal(dialog.props.user.id, "tech");
  assert.equal(dialog.props.membership.name, branch.name);
  assert.equal(dialog.props.canAssignBranch, true);
  dialog.props.close();
  toolbar.props.onQuery("other");
  assert.equal(nodes(render(), n => n.type === "user-management").length, 0);
  assert.match(strings(render()), /Không tìm thấy người dùng/);
});

test("employee tab leaves manager actions on the site header", async () => {
  const profile = {
    id: "admin",
    customerId: "c",
    roles: ["CUSTOMER_ADMIN"],
    userType: "CUSTOMER",
  };
  const site = { id: "a", name: "Đà Nẵng", status: "ACTIVE" };
  const { host, pages } = setup(
    () => Response.json({ sites: [site], items: [] }),
    profile,
  );
  host.render(pages.UsersPage, { site });
  await settle();
  const tree = host.render(pages.UsersPage, { site });
  const toolbar = nodes(tree, (n) => n.type === "table-toolbar")[0];
  assert.match(strings(toolbar.props.actions), /Mời nhân viên/);
  assert.doesNotMatch(strings(tree), /Gán quản lý/);
});
