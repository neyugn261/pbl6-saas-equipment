export type WorkspaceRole =
  | "PLATFORM_ADMIN"
  | "TENANT_ADMIN"
  | "SERVICE_MANAGER"
  | "DISPATCHER"
  | "TECHNICIAN"
  | "INVENTORY_STAFF"
  | "CUSTOMER_ADMIN"
  | "CUSTOMER_SITE_MANAGER"
  | "CUSTOMER_USER";
export type NavigationItem = {
  path: string;
  label: string;
  group: string;
  icon: string;
  roles: readonly WorkspaceRole[];
};
export const roleNames: Record<WorkspaceRole, string> = {
  PLATFORM_ADMIN: "Quản trị nền tảng",
  TENANT_ADMIN: "Quản lý doanh nghiệp",
  SERVICE_MANAGER: "Quản lý dịch vụ",
  DISPATCHER: "Điều phối viên",
  TECHNICIAN: "Kỹ thuật viên",
  INVENTORY_STAFF: "Nhân viên kho",
  CUSTOMER_ADMIN: "Quản trị khách hàng",
  CUSTOMER_SITE_MANAGER: "Quản lý cơ sở",
  CUSTOMER_USER: "Người dùng khách hàng",
};
export const staffCreationRoles = [
  "SERVICE_MANAGER",
  "INVENTORY_STAFF",
  "TECHNICIAN",
] as const;
export const roleDescriptions: Record<
  Exclude<WorkspaceRole, "INVENTORY_STAFF">,
  { title: string; description: string }
> = {
  PLATFORM_ADMIN: {
    title: "Không gian quản trị nền tảng",
    description:
      "Theo dõi doanh nghiệp sử dụng và tiếp tục các công việc quản trị.",
  },
  TENANT_ADMIN: {
    title: "Doanh nghiệp của bạn hôm nay",
    description:
      "Nắm tình hình dịch vụ và quản lý tổ chức trong một không gian.",
  },
  SERVICE_MANAGER: {
    title: "Giữ mọi việc dịch vụ trong tầm nhìn",
    description:
      "Ưu tiên yêu cầu cần quyết định, theo sát công việc và chăm sóc thiết bị.",
  },
  DISPATCHER: {
    title: "Sắp xếp công việc, kết nối đội ngũ",
    description:
      "Theo dõi lệnh chờ phân công và lịch thực hiện của kỹ thuật viên.",
  },
  TECHNICIAN: {
    title: "Sẵn sàng cho công việc tiếp theo",
    description:
      "Xem việc được giao, cập nhật tiến độ và ghi nhận kết quả thực hiện.",
  },
  CUSTOMER_ADMIN: {
    title: "Thiết bị của bạn được chăm sóc ra sao?",
    description:
      "Theo dõi dịch vụ, xem hồ sơ và xử lý những xác nhận đang chờ bạn.",
  },
  CUSTOMER_SITE_MANAGER: {
    title: "Cơ sở của tôi",
    description: "Theo dõi thiết bị và báo lỗi nội bộ.",
  },
  CUSTOMER_USER: {
    title: "Chúng tôi có thể hỗ trợ gì cho bạn?",
    description: "Tìm thiết bị, gửi yêu cầu và theo dõi từng bước xử lý.",
  },
};
const staff: WorkspaceRole[] = [
  "TENANT_ADMIN",
  "SERVICE_MANAGER",
  "DISPATCHER",
  "TECHNICIAN",
];
const customer: WorkspaceRole[] = ["CUSTOMER_ADMIN"];
const equipment: WorkspaceRole[] = [...staff, "INVENTORY_STAFF"];
const links: NavigationItem[] = [
  {
    path: "/portal/site-info",
    label: "Cơ sở của tôi",
    group: "Doanh nghiệp của bạn",
    icon: "MapPin",
    roles: ["CUSTOMER_SITE_MANAGER"],
  },
  {
    path: "/portal/member/equipment",
    label: "Thiết bị của cơ sở",
    group: "Cơ sở",
    icon: "MapPin",
    roles: ["CUSTOMER_USER"],
  },
  {
    path: "/portal/issues",
    label: "Báo lỗi của tôi",
    group: "Cơ sở",
    icon: "ClipboardList",
    roles: ["CUSTOMER_USER"],
  },
  {
    path: "/portal/issues",
    label: "Báo lỗi cơ sở",
    group: "Dịch vụ của bạn",
    icon: "ClipboardList",
    roles: ["CUSTOMER_SITE_MANAGER"],
  },
  {
    path: "/admin/registration-requests",
    label: "Yêu cầu đăng ký",
    group: "Quản lý kinh doanh",
    icon: "ClipboardList",
    roles: ["PLATFORM_ADMIN"],
  },
  {
    path: "/admin/plans",
    label: "Gói thuê bao",
    group: "Quản lý kinh doanh",
    icon: "Layers",
    roles: ["PLATFORM_ADMIN"],
  },
  {
    path: "/admin/upgrade-requests",
    label: "Đề xuất nâng cấp",
    group: "Quản lý kinh doanh",
    icon: "ArrowUpRight",
    roles: ["PLATFORM_ADMIN"],
  },
  {
    path: "/admin/usage",
    label: "Mức sử dụng",
    group: "Quản trị nền tảng",
    icon: "BarChart3",
    roles: ["PLATFORM_ADMIN"],
  },
  {
    path: "/admin/tenant-admins",
    label: "Quản trị viên doanh nghiệp",
    group: "Quản trị nền tảng",
    icon: "Users",
    roles: ["PLATFORM_ADMIN"],
  },
  {
    path: "/app/public-qr-inquiries",
    label: "Báo lỗi QR chờ xác minh",
    group: "Công việc dịch vụ",
    icon: "ClipboardList",
    roles: ["SERVICE_MANAGER"],
  },
  {
    path: "/admin/tenants",
    label: "Doanh nghiệp sử dụng",
    group: "Quản lý kinh doanh",
    icon: "Building2",
    roles: ["PLATFORM_ADMIN"],
  },
  {
    path: "/admin/audit-logs",
    label: "Nhật ký quản trị",
    group: "Quản trị nền tảng",
    icon: "History",
    roles: ["PLATFORM_ADMIN"],
  },
  {
    path: "/app/service-requests",
    label: "Yêu cầu dịch vụ",
    group: "Công việc dịch vụ",
    icon: "ClipboardList",
    roles: staff,
  },
  {
    path: "/app/work-orders",
    label: "Lệnh công việc",
    group: "Công việc dịch vụ",
    icon: "Wrench",
    roles: staff,
  },
  {
    path: "/app/technicians",
    label: "Đội ngũ kỹ thuật",
    group: "Công việc dịch vụ",
    icon: "UserCog",
    roles: ["TENANT_ADMIN", "SERVICE_MANAGER", "DISPATCHER"],
  },
  {
    path: "/app/maintenance",
    label: "Bảo trì định kỳ",
    group: "Công việc dịch vụ",
    icon: "History",
    roles: ["TENANT_ADMIN", "SERVICE_MANAGER", "DISPATCHER"],
  },

  {
    path: "/app/equipment",
    label: "Thiết bị",
    group: "Khách hàng & thiết bị",
    icon: "Boxes",
    roles: equipment,
  },
  {
    path: "/app/customers",
    label: "Khách hàng",
    group: "Khách hàng & thiết bị",
    icon: "Building2",
    roles: staff,
  },
  {
    path: "/app/service-catalogue",
    label: "Chính sách hậu mãi",
    group: "Khách hàng & thiết bị",
    icon: "Boxes",
    roles: ["TENANT_ADMIN", "SERVICE_MANAGER"],
  },
  {
    path: "/app/equipment-history",
    label: "Lịch sử thiết bị",
    group: "Khách hàng & thiết bị",
    icon: "History",
    roles: staff,
  },
  {
    path: "/app/inventory/warehouses",
    label: "Kho & tồn kho",
    group: "Kho phụ tùng",
    icon: "Factory",
    roles: ["TENANT_ADMIN", "SERVICE_MANAGER", "TECHNICIAN", "INVENTORY_STAFF"],
  },
  {
    path: "/app/inventory/requests",
    label: "Phiếu phụ tùng",
    group: "Kho phụ tùng",
    icon: "Package",
    roles: ["TENANT_ADMIN", "SERVICE_MANAGER", "INVENTORY_STAFF"],
  },
  {
    path: "/app/inventory/transactions",
    label: "Giao dịch & đối soát",
    group: "Kho phụ tùng",
    icon: "SlidersHorizontal",
    roles: ["TENANT_ADMIN", "INVENTORY_STAFF"],
  },
  {
    path: "/app/organization/company",
    label: "Thông tin doanh nghiệp",
    group: "Quản lý doanh nghiệp",
    icon: "Building2",
    roles: ["TENANT_ADMIN"],
  },
  {
    path: "/app/organization/service-branches",
    label: "Ngoại lệ phân bổ",
    group: "Quản lý doanh nghiệp",
    icon: "MapPin",
    roles: ["TENANT_ADMIN"],
  },
  {
    path: "/app/organization/branches",
    label: "Cơ sở",
    group: "Quản lý doanh nghiệp",
    icon: "MapPin",
    roles: ["TENANT_ADMIN"],
  },
  {
    path: "/app/organization/users",
    label: "Nhân sự",
    group: "Quản lý doanh nghiệp",
    icon: "Users",
    roles: ["TENANT_ADMIN"],
  },
  {
    path: "/app/organization/activity",
    label: "Nhật ký hoạt động",
    group: "Quản lý doanh nghiệp",
    icon: "History",
    roles: ["TENANT_ADMIN"],
  },
  {
    path: "/app/subscription",
    label: "Gói thuê bao",
    group: "Quản lý doanh nghiệp",
    icon: "Layers",
    roles: ["TENANT_ADMIN"],
  },
  {
    path: "/portal/company",
    label: "Thông tin doanh nghiệp",
    group: "Quản lý doanh nghiệp",
    icon: "Building2",
    roles: customer,
  },
  {
    path: "/portal/locations",
    label: "Cơ sở",
    group: "Quản lý doanh nghiệp",
    icon: "MapPin",
    roles: customer,
  },
  {
    path: "/portal/users",
    label: "Nhân sự",
    group: "Quản lý doanh nghiệp",
    icon: "Users",
    roles: customer,
  },
  {
    path: "/portal/equipment",
    label: "Thiết bị",
    group: "Quản lý doanh nghiệp",
    icon: "Boxes",
    roles: customer,
  },
  {
    path: "/portal/issues",
    label: "Báo lỗi nội bộ",
    group: "Dịch vụ & bảo trì",
    icon: "ClipboardList",
    roles: customer,
  },
  {
    path: "/portal/requests",
    label: "Yêu cầu hỗ trợ",
    group: "Dịch vụ & bảo trì",
    icon: "ClipboardList",
    roles: [...customer, "CUSTOMER_SITE_MANAGER"],
  },
  {
    path: "/portal/maintenance",
    label: "Lịch bảo trì",
    group: "Dịch vụ & bảo trì",
    icon: "History",
    roles: [...customer, "CUSTOMER_SITE_MANAGER"],
  },
  {
    path: "/app/reports",
    label: "Báo cáo dịch vụ",
    group: "Tiện ích",
    icon: "Gauge",
    roles: ["TENANT_ADMIN", "SERVICE_MANAGER"],
  },
  {
    path: "/app/notifications",
    label: "Thông báo",
    group: "Tiện ích",
    icon: "Bell",
    roles: [...staff, "INVENTORY_STAFF"],
  },
  {
    path: "/portal/notifications",
    label: "Thông báo",
    group: "Tiện ích",
    icon: "Bell",
    roles: [...customer, "CUSTOMER_USER", "CUSTOMER_SITE_MANAGER"],
  },
  {
    path: "/admin/notifications",
    label: "Thông báo",
    group: "Tiện ích",
    icon: "Bell",
    roles: ["PLATFORM_ADMIN"],
  },
  {
    path: "/app/profile",
    label: "Tài khoản của tôi",
    group: "Tiện ích",
    icon: "UserCog",
    roles: [...staff, "INVENTORY_STAFF"],
  },
  {
    path: "/portal/profile",
    label: "Tài khoản của tôi",
    group: "Tiện ích",
    icon: "UserCog",
    roles: [...customer, "CUSTOMER_USER", "CUSTOMER_SITE_MANAGER"],
  },
  {
    path: "/admin/profile",
    label: "Tài khoản của tôi",
    group: "Tiện ích",
    icon: "UserCog",
    roles: ["PLATFORM_ADMIN"],
  },
];
export function navigationFor(roles: readonly string[]) {
  return links
    .filter(
      (item) =>
        item.path !== "/app/organization/service-branches" &&
        !(roles.includes("SERVICE_MANAGER") && item.path === "/app/work-orders") &&
        item.roles.some((role) => roles.includes(role)),
    )
    .map((item) => ({
      ...item,
      label:
        roles.includes("SERVICE_MANAGER") && item.path === "/app/service-requests"
          ? "Quản lý dịch vụ"
          : roles.includes("CUSTOMER_ADMIN") && item.path === "/portal/profile"
          ? "Hồ sơ cá nhân"
          : roles.includes("TENANT_ADMIN") &&
              item.path === "/app/service-requests"
            ? "Theo dõi yêu cầu"
            : roles.includes("TENANT_ADMIN") && item.path === "/app/work-orders"
              ? "Giám sát lệnh công việc"
              : roles.includes("SERVICE_MANAGER") &&
                  item.path === "/app/equipment-history"
                ? "Lịch sử sự kiện"
                : roles.includes("TECHNICIAN") &&
                    !roles.some((role) =>
                      [
                        "TENANT_ADMIN",
                        "SERVICE_MANAGER",
                        "DISPATCHER",
                      ].includes(role),
                    ) &&
                    item.path === "/app/work-orders"
                  ? "Công việc của tôi"
                  : item.label,
    }));
}
export function primaryRole(roles: readonly string[]): WorkspaceRole {
  return (
    (
      [
        "PLATFORM_ADMIN",
        "TENANT_ADMIN",
        "SERVICE_MANAGER",
        "DISPATCHER",
        "INVENTORY_STAFF",
        "TECHNICIAN",
        "CUSTOMER_ADMIN",
        "CUSTOMER_SITE_MANAGER",
        "CUSTOMER_USER",
      ] as const
    ).find((role) => roles.includes(role)) ?? "CUSTOMER_USER"
  );
}
