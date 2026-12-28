import { useDirectory } from "../../routes/registration-data";
import BranchDesk from "./BranchDesk";
import OperationsDesk from "./OperationsDesk";
import "./staff-desk.css";
import ServiceManagerDashboard from "./ServiceManagerDashboard";
import InventoryStaffDashboard from "./InventoryStaffDashboard";
import CustomerDashboard from "./CustomerDashboard";
import {
  PlatformAdministrationDashboard,
  TenantAdministrationDashboard,
} from "../../routes/AdministrationDashboard";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import {
  Building2,
  CheckCircle2,
  LayoutDashboard,
  ClipboardList,
  type LucideIcon,
} from "lucide-react";
import { useSession } from "../../auth/session";
import { primaryRole } from "./role-workspace";

type DeskView = readonly [string, string, LucideIcon];
const tenantViews = [
  ["admin", "Quản lý doanh nghiệp", LayoutDashboard],
  ["branches", "Làm việc theo cơ sở", Building2],
] as const;
const customerViews = [
  ["admin", "Quản trị khách hàng", LayoutDashboard],
  ["manager", "Quản lý cơ sở", ClipboardList],
] as const;

function DeskTabs({
  views,
  desk,
  base,
}: {
  views: readonly DeskView[];
  desk: string;
  base: string;
}) {
  return (
    <nav className="desk-roles" aria-label="Bàn làm việc theo vai trò">
      {views.map(([key, label, Icon]) => (
        <Link
          key={key}
          aria-current={desk === key ? "page" : undefined}
          to={key === "admin" ? base : base + "?desk=" + key}
        >
          <Icon size={17} aria-hidden="true" />
          {label}
        </Link>
      ))}
    </nav>
  );
}

function SiteDesk({ customerId }: { customerId: string }) {
  const [params, setParams] = useSearchParams();
  const sites = useDirectory<
    { id: string; name: string; code?: string; address?: string }[]
  >("organization", "/customers/" + customerId + "/branch-directory", 0);
  if (sites.error)
    return <p role="alert">Không tải được danh sách cơ sở. {sites.error}</p>;
  if (!sites.value) return <p role="status">Đang tải cơ sở…</p>;
  const selected = sites.value.find((site) => site.id === params.get("siteId"));
  return (
    <>
      <section className="cd-sites" aria-label="Chọn cơ sở làm việc">
        <h2>Chọn cơ sở làm việc</h2>
        <div className="cd-site-options">
          {sites.value.map((site) => {
            const active = selected?.id === site.id;
            return (
              <button
                type="button"
                key={site.id}
                aria-pressed={active}
                onClick={() => setParams({ desk: "manager", siteId: site.id })}
              >
                <Building2 size={21} aria-hidden="true" />
                <span>
                  <strong>{site.name}</strong>
                  <small>
                    {[site.code, site.address].filter(Boolean).join(" · ")}
                  </small>
                </span>
                {active && <CheckCircle2 size={19} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </section>
      {!sites.value.length && <p>Doanh nghiệp chưa có cơ sở.</p>}
      {selected && (
        <CustomerDashboard
          key={selected.id}
          role="CUSTOMER_ADMIN"
          siteId={selected.id}
        />
      )}
    </>
  );
}

export default function RoleDashboard() {
  const { profile } = useSession();
  const [params] = useSearchParams();
  if (!profile) return null;
  // Match the route guard before primaryRole can fall back to CUSTOMER_ADMIN.
  if (profile.roles.includes("CUSTOMER_USER"))
    return <Navigate to="/403" replace />;
  const role = primaryRole(profile.roles);
  if (role === "PLATFORM_ADMIN") return <PlatformAdministrationDashboard />;
  if (profile.userType === "CUSTOMER") {
    if (role === "CUSTOMER_SITE_MANAGER")
      return <CustomerDashboard key={role} role={role} />;
    if (role !== "CUSTOMER_ADMIN") return <Navigate to="/portal" replace />;
    const desk = params.get("desk") === "manager" ? "manager" : "admin";
    return (
      <div className="staff-desk">
        <DeskTabs views={customerViews} desk={desk} base="/portal" />
        {desk === "manager" && profile.customerId ? (
          <SiteDesk customerId={profile.customerId} />
        ) : (
          <CustomerDashboard key={role} role={role} />
        )}
      </div>
    );
  }
  if (role === "TENANT_ADMIN") {
    const branchMode = !!params.get("branchId") ||
      ["branches", "manager", "inventory", "technician", "dispatcher", "activity"].includes(params.get("desk") ?? "") ||
      ["model-setup", "planning", "services", "coordination"].includes(params.get("tab") ?? "");
    return (
      <div className="staff-desk">
        <DeskTabs views={tenantViews} desk={branchMode ? "branches" : "admin"} base="/app/dashboard" />
        {branchMode ? (
          <BranchDesk roles={profile.roles} />
        ) : (
          <TenantAdministrationDashboard />
        )}
      </div>
    );
  }
  return (
    <div className="staff-desk">
      {role === "INVENTORY_STAFF" ? (
        <InventoryStaffDashboard key={params.get("warehouseId")} />
      ) : role === "SERVICE_MANAGER" ? (
        <ServiceManagerDashboard />
      ) : (
        <OperationsDesk key={role} desk={role === "DISPATCHER" ? "dispatcher" : "technician"} admin={false} />
      )}
    </div>
  );
}
