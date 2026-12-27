import OperationsDesk from "./OperationsDesk";
import "./staff-desk.css";
import ServiceManagerDashboard from "./ServiceManagerDashboard";
import InventoryStaffDashboard from "./InventoryStaffDashboard";
import CustomerDashboard from "./CustomerDashboard";
import {
  PlatformAdministrationDashboard,
  TenantAdministrationDashboard,
} from "../../routes/AdministrationDashboard";
import { Link, useSearchParams } from "react-router-dom";
import {
  CalendarDays,
  LayoutDashboard,
  Warehouse,
  ClipboardList,
  Wrench,
} from "lucide-react";
import { useSession } from "../../auth/session";
import { primaryRole } from "./role-workspace";

export default function RoleDashboard() {
  const { profile } = useSession();
  const [params] = useSearchParams();
  if (!profile) return null;
  const role = primaryRole(profile.roles);
  if (role === "PLATFORM_ADMIN") return <PlatformAdministrationDashboard />;
  if (profile.userType === "CUSTOMER")
    return <CustomerDashboard key={role} role={role} />;
  const admin = role === "TENANT_ADMIN";
  const tab = params.get("tab") ?? "";
  const granted = {
    admin: "TENANT_ADMIN",
    manager: "SERVICE_MANAGER",
    dispatcher: "DISPATCHER",
    technician: "TECHNICIAN",
    inventory: "INVENTORY_STAFF",
  };
  const views = (
    [
      ["admin", "Quản trị doanh nghiệp", LayoutDashboard],
      ["manager", "Quản lý dịch vụ", ClipboardList],
      ["dispatcher", "Điều phối viên", CalendarDays],
      ["technician", "Kỹ thuật viên", Wrench],
      ["inventory", "Nhân viên kho", Warehouse],
    ] as const
  ).filter((v) => profile.roles.includes(granted[v[0]]));
  const desk = admin
    ? ["model-setup", "planning", "services", "coordination"].includes(tab) &&
      profile.roles.includes("SERVICE_MANAGER")
      ? "manager"
      : (views.find((v) => v[0] === params.get("desk"))?.[0] ?? "admin")
    : role === "SERVICE_MANAGER"
      ? "manager"
      : role === "INVENTORY_STAFF"
        ? "inventory"
        : role === "DISPATCHER"
          ? "dispatcher"
          : "technician";
  return (
    <div className="staff-desk">
      {admin && views.length > 1 && (
        <nav className="desk-roles" aria-label="Bàn làm việc theo vai trò">
          {views.map(([key, label, Icon]) => (
            <Link
              key={key}
              aria-current={desk === key ? "page" : undefined}
              to={
                key === "admin"
                  ? "/app/dashboard"
                  : "/app/dashboard?desk=" + key
              }
            >
              <Icon size={17} aria-hidden="true" />
              {label}
            </Link>
          ))}
        </nav>
      )}
      {desk === "inventory" ? (
        <InventoryStaffDashboard
          key={params.get("warehouseId")}
          admin={admin}
        />
      ) : desk === "manager" ? (
        <ServiceManagerDashboard />
      ) : desk === "dispatcher" || desk === "technician" ? (
        <OperationsDesk key={desk} desk={desk} admin={admin} />
      ) : (
        <TenantAdministrationDashboard key={params.get("queue")} />
      )}
    </div>
  );
}
