import type { ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowUpRight,
  ChevronRight,
  LogOut,
  Wrench,
} from "lucide-react";
import { logout, useSession } from "../../auth/session";
import { NotificationBell } from "../notifications/NotificationInbox";
import { useWorkspaceData } from "./workspace-data";
import { navigationFor, primaryRole, roleNames } from "./role-workspace";
import "../platform/platform-shell.css";

const groupNames: Record<string, string> = {
  "Công việc dịch vụ": "Dịch vụ kỹ thuật",
  "Khách hàng & thiết bị": "Khách hàng",
  "Kho phụ tùng": "Kho phụ tùng",
  "Tiện ích": "Tiện ích",
};

const platformGroupNames: Record<string, string> = {
  "Quản lý kinh doanh": "Doanh nghiệp & thuê bao",
  "Quản trị nền tảng": "Quản trị",
};

/** All links still come from the role catalogue, including combined roles. */
export default function ServiceManagerShell({
  children,
}: {
  children: ReactNode;
}) {
  const { profile, clear } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const companyPath = profile?.userType === "TENANT_STAFF"
    ? "/staff/me/company"
    : profile?.userType === 'CUSTOMER' && profile.customerId && !profile.roles.includes('CUSTOMER_ADMIN')
      ? '/site-members/company'
    : profile?.roles.includes('CUSTOMER_ADMIN') && profile.customerId
      ? `/customers/${profile.customerId}`
      : null;
  const assigned = profile?.userType === "TENANT_STAFF" &&
    profile.roles.includes("INVENTORY_STAFF") && !profile.roles.includes("TENANT_ADMIN");
  const company = useWorkspaceData<{ name: string }>("organization", companyPath);
  const warehouses = useWorkspaceData<{ items: { name: string }[] }>(
    "inventory", assigned ? "/warehouses?page=1&pageSize=1" : null,
  );
  if (!profile) return null;
  const navigation = navigationFor(profile.roles);
  const role = primaryRole(profile.roles);
  const customer = profile.userType === "CUSTOMER";
  const platform = profile.userType === "PLATFORM_STAFF";
  const workspaceLabel = platform
    ? "Quản trị nền tảng"
    : customer
      ? "Dịch vụ thiết bị của bạn"
      : roleNames[role];
  const homePath = platform ? "/admin/dashboard" : role === 'CUSTOMER_USER' ? '/portal/member'
    : role === 'CUSTOMER_SITE_MANAGER' ? '/portal/site' : customer ? '/portal' : '/dashboard';
  const homeLabel = customer
    ? "Bàn làm việc"
    : platform
      ? "Tổng quan"
      : "Bàn làm việc";
  const profilePath = platform
    ? "/admin/profile"
    : customer
      ? "/portal/profile"
      : "/app/profile";
  const notificationPath = platform ? "/admin/notifications" : customer ? "/portal/notifications" : "/app/notifications";
  const history = navigation.find((item) =>
    item.path.endsWith("/equipment-history"),
  );
  const footerPath = role === 'CUSTOMER_ADMIN' ? '/portal/equipment' :
    role==='CUSTOMER_USER'?'/portal/member/equipment':role==='CUSTOMER_SITE_MANAGER'?'/portal/site-info':history?.path ??
    (platform ? "/admin/tenants" : "/app/inventory/warehouses");
  const footerLabel = role === 'CUSTOMER_ADMIN' ? 'Thiết bị' : role==='CUSTOMER_USER'?'Thiết bị của cơ sở':role==='CUSTOMER_SITE_MANAGER'?'Cơ sở của tôi':history
    ? (profile.roles.includes('SERVICE_MANAGER') ? 'Lịch sử sự kiện đã ghi nhận' : 'Lịch sử thiết bị đã ghi nhận')
    : platform
      ? "Doanh nghiệp sử dụng"
      : "Tra cứu tồn kho";
  const managerOrder = profile.roles.includes("SERVICE_MANAGER") && location.pathname.startsWith("/app/work-orders");
  const section = navigation.find(
    (item) =>
      (managerOrder && item.path === "/app/service-requests") ||
      location.pathname === item.path ||
      (location.pathname === '/portal/equipment-history' && item.path === '/portal/equipment') ||
      (platform && location.pathname === "/admin/contracts" && item.path === "/admin/tenants") ||
      location.pathname.startsWith(`${item.path}/`) ||
      (item.path === "/app/equipment" && location.pathname.startsWith("/app/equipment-registrations/")),
  );
  const groups = [...new Set(navigation.map((item) => item.group))];
  const dashboard = [
    "/dashboard",
    "/app/dashboard",
    "/admin",
    "/admin/dashboard",
    "/portal",
    "/portal/member",
    "/portal/site",
  ].includes(location.pathname);
  const activeGroup = section?.group ?? groups[0];
  const localLinks = navigation.filter((item) => item.group === activeGroup);
  const initials = profile.fullName
    .split(" ")
    .slice(-2)
    .map((part) => part[0])
    .join("");
  return (
    <div className="workshop-shell" data-workspace-role={role}>
      <a className="workshop-skip" href="#workshop-main">
        Đến nội dung chính
      </a>
      <header className="workshop-top">
        <Link
          className="workshop-brand"
          to={homePath}
          aria-label={`Servio — ${homeLabel}`}
        >
          <span>
            <Wrench size={20} aria-hidden="true" />
          </span>
          <strong>servio</strong>
        </Link>
        <div className={platform ? "workshop-context" : "workshop-context workshop-company"}>
          <strong>{platform ? workspaceLabel : company.data?.name ||
            (company.loading ? "Đang tải tên công ty…" : "Chưa tải được tên công ty")}</strong>
          {!platform && <small>
            {workspaceLabel}
            {assigned && ` · ${warehouses.data?.items[0]?.name ||
              (warehouses.loading ? "Đang tải kho…" : warehouses.error ? "Chưa tải được kho" : "Chưa được phân kho")}`}
          </small>}
        </div>
        <div className="workshop-account">
          <NotificationBell href={notificationPath} />
          <Link
            className="workshop-person"
            to={profilePath}
            aria-label={`Tài khoản ${profile.fullName}`}
          >
            <span className="workshop-initials" aria-hidden="true">
              {initials}
            </span>
            <span>
              <strong>{profile.fullName}</strong>
              {!platform && <small>
                {profile.roles
                  .map(
                    (role) => roleNames[role as keyof typeof roleNames] ?? role,
                  )
                  .join(", ")}
              </small>}
            </span>
          </Link>
          <button
            className="workshop-logout"
            type="button"
            aria-label="Đăng xuất"
            onClick={async () => {
              await logout();
              clear();
              navigate(platform ? "/platform/login" : "/login");
            }}
          >
            <LogOut size={16} aria-hidden="true" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </header>
      <nav className="workshop-navigation" aria-label="Điều hướng chính">
        <Link to={homePath} aria-current={dashboard ? "page" : undefined}>
          {homeLabel}
        </Link>
        {groups.map((group) => (
          <Link
            key={group}
            to={navigation.find((item) => item.group === group)!.path}
            aria-current={
              !dashboard && activeGroup === group ? "true" : undefined
            }
          >
            {platform ? (platformGroupNames[group] ?? group) : (groupNames[group] ?? group)}
          </Link>
        ))}
      </nav>
      {!dashboard && <nav className="workshop-local-nav" aria-label={(platform ? platformGroupNames : groupNames)[activeGroup] ?? activeGroup}>
        {localLinks.map((item) => (
          <NavLink key={item.path} to={item.path} className={managerOrder && item === section ? "active" : undefined}>
            {item.label}
          </NavLink>
        ))}
      </nav>}
      <main id="workshop-main" className="sm-workspace workshop-main">
        <nav className="workshop-breadcrumbs" aria-label="Đường dẫn">
          <Link to={homePath}>{homeLabel}</Link>
          {!dashboard && (
            <>
              <ChevronRight size={13} aria-hidden="true" />
              <Link to={section?.path ?? homePath}>
                {section?.label ?? "Không gian làm việc"}
              </Link>
              {section && location.pathname !== section.path && (
                <>
                  <ChevronRight size={13} aria-hidden="true" />
                  <span>
                    {location.pathname.endsWith("/new")
                      ? "Tạo mới"
                      : platform && location.pathname.includes("/contracts/")
                        ? "Chi tiết hợp đồng"
                        : "Chi tiết hồ sơ"}
                  </span>
                </>
              )}
            </>
          )}
        </nav>
        <div key={profile.id}>{children}</div>
      </main>
      {!platform && <footer className="workshop-footer">
        <span>Servio / {workspaceLabel}</span>
        <Link to={footerPath}>
          {footerLabel} <ArrowUpRight size={13} aria-hidden="true" />
        </Link>
      </footer>}
    </div>
  );
}
