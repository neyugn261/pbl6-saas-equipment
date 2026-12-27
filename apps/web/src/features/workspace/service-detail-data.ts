export const closedCaseStatuses = ["COMPLETED", "CANCELLED", "CLOSED", "RESOLVED", "REJECTED"];
import type { Row } from "./workspace-data";
export const serviceLabels: Record<string, string> = {
  LABOR: "Nhân công",
  PART: "Phụ tùng",
  TRAVEL: "Di chuyển",
  OTHER: "Khác",
  DRAFT: "Bản nháp",
  SENT: "Đã gửi khách hàng",
  APPROVED: "Đã chấp thuận",
  REJECTED: "Đã từ chối",
  EXPIRED: "Hết hiệu lực",
  SUPERSEDED: "Đã có phiên bản mới",
  PUBLISHED: "Đã công bố",
  ARCHIVED: "Đã lưu trữ",
  SAFETY_CHECK: "Kiểm tra an toàn",
  INSPECT: "Kiểm tra",
  MEASURE: "Đo kiểm thông số",
  CLEAN: "Vệ sinh",
  LUBRICATE: "Bôi trơn",
  TIGHTEN: "Siết chặt / Gia cố",
  ADJUST: "Hiệu chỉnh",
  CALIBRATE: "Hiệu chuẩn",
  REPLACE: "Thay thế",
  TEST: "Chạy thử",
  MANUFACTURING_DEFECT: "Lỗi sản xuất",
  ACCIDENTAL_DAMAGE: "Va đập / rơi vỡ",
  LIQUID_INGRESS: "Vào nước",
  MISUSE: "Sử dụng sai hướng dẫn",
  WEAR_AND_TEAR: "Hao mòn",
  PASSED: "Đạt",
  NOT_DONE: "Chưa thực hiện",
  DONE: "Đã thực hiện",
  NOT_APPLICABLE: "Không áp dụng",
  STANDARD: "Bảo hành tiêu chuẩn",
  EXTENDED: "Bảo hành mở rộng",
  NO_WARRANTY: "Không có bảo hành",
  installationDate: "Ngày lắp đặt",
  WORK_ORDER_SERVICE: "Hệ thống tạo lệnh",
  WORK_ORDER_TEAM: "Đội ngũ thực hiện",
  LINKED: "Đã liên kết",
  NONE: "Không có bước chờ",
  CUSTOMER: "Khách hàng",
  INTERNAL: "Nội bộ",
  CREATED: "Mới tạo",
  ASSIGNED: "Đã phân công",
  ACCEPTED: "Đã nhận",
  TRAVELLING: "Đang di chuyển",
  IN_PROGRESS: "Đang thực hiện",
  ON_HOLD: "Tạm dừng",
  COMPLETED: "Hoàn tất",
  CANCELLED: "Đã hủy",
  ACTIVE: "Đang hoạt động",
  PAUSED: "Tạm dừng",
  FAILED: "Thất bại",
  WORK_ORDER_CREATED: "Đã tạo lệnh công việc",
  INACTIVE: "Ngừng hoạt động",
  QR_CREATED: "Tạo mã QR",
  QR_REPRINTED: "Cấp lại mã QR",
  QR_REVOKED: "Thu hồi mã QR",
  LOW: "Thấp",
  NORMAL: "Bình thường",
  MEDIUM: "Trung bình",
  HIGH: "Cao",
  URGENT: "Khẩn cấp",
  WARRANTY: "Bảo hành",
  REPAIR: "Sửa chữa",
  MAINTENANCE: "Bảo trì",
  INSPECTION: "Khảo sát",
  RESOLVED: "Đã xử lý",
  PARTIALLY_RESOLVED: "Xử lý một phần",
  UNRESOLVED: "Chưa xử lý được",
  MONTH: "tháng",
  YEAR: "năm",
  DAY: "ngày",
  WEEK: "tuần",
  IN_WARRANTY: "Trong hạn bảo hành",
  OUT_OF_WARRANTY: "Ngoài hạn bảo hành",
  COVERED: "Thuộc phạm vi bảo hành",
  NOT_COVERED: "Không thuộc phạm vi bảo hành",
  UNKNOWN: "Chưa xác nhận",
  NOT_ASSESSED: "Chưa đánh giá",
  RETIRED: "Ngừng sử dụng",
  OUT_OF_SERVICE: "Chưa đưa vào dịch vụ",
  UNASSIGNED: "Đã gỡ phân công",
  PASS: "Đạt",
  FAIL: "Không đạt",
  SKIPPED: "Bỏ qua",
  PENDING: "Chờ thực hiện",
  CREATE: "Tạo công việc",
  ASSIGN: "Phân công kỹ thuật viên",
  REASSIGN: "Phân công lại",
  UPDATE: "Cập nhật thông tin",
  SUBMIT: "Gửi xác nhận",
  ACCEPT: "Chấp thuận",
  REJECT: "Từ chối",
  CANCEL: "Hủy",
  ACTIVATE: "Kích hoạt thiết bị",
  EXPIRE: "Hết hạn xác nhận",
  equipmentId: "Thiết bị",
  customerId: "Khách hàng",
  customerSiteId: "Địa điểm",
  serialNumber: "Số serial",
  commissionedDate: "Ngày vận hành",
  handoverDate: "Ngày bàn giao",
  displayName: "Tên thiết bị",
  technicalSpecifications: "Thông số kỹ thuật",
  status: "Trạng thái",
  name: "Tên",
  description: "Mô tả",
  nextDueDate: "Kỳ đến hạn kế tiếp",
  planName: "Tên kế hoạch bảo trì",
  anchorDate: "Ngày làm mốc tính chu kỳ",
  termMode: "Thời hạn áp dụng",
  termYears: "Số năm áp dụng",
  endDate: "Ngày kết thúc kế hoạch",
  scheduledDate: "Ngày đến hạn bảo trì",
  lastCompletedAt: "Lần hoàn tất gần nhất",
  snapshotVersion: "Phiên bản thông tin thiết bị",
  UNLIMITED: "Không giới hạn thời gian (đến khi ngừng kế hoạch)",
  YEARS: "Theo số năm quy định",
  WARRANTY_END: "Đến khi hết bảo hành",
  COMMITMENT: "Theo thời hạn gói đã chọn",
  frequencyUnit: "Đơn vị chu kỳ",
  frequencyValue: "Chu kỳ",
  scheduledStart: "Bắt đầu dự kiến",
  scheduledEnd: "Kết thúc dự kiến",
  oldValue: "Giá trị trước sự kiện",
  newValue: "Giá trị sau sự kiện",
  before: "Giá trị trước sự kiện",
  after: "Giá trị sau sự kiện",
  reason: "Lý do",
  note: "Ghi chú",
  SERVICE_MANAGER: "Quản lý dịch vụ",
  DISPATCHER: "Điều phối viên",
  TECHNICIAN: "Kỹ thuật viên",
  TENANT_ADMIN: "Quản trị doanh nghiệp",
  CUSTOMER_ADMIN: "Quản trị khách hàng",
  CUSTOMER_SITE_MANAGER: "Quản lý cơ sở",
  CUSTOMER_USER: "Khách hàng",
};

/** Equipment lifecycle is not a technical assertion about the machine. */
export function equipmentLifecycleLabel(status: unknown) {
  return (
    (
      {
        ACTIVE: "Đã đưa vào dịch vụ",
        IN_SERVICE: "Đang có hoạt động dịch vụ",
        OUT_OF_SERVICE: "Chưa đưa vào dịch vụ",
        RETIRED: "Đã ngừng sử dụng",
      } as Record<string, string>
    )[String(status)] ?? "Chưa xác nhận vòng đời"
  );
}
export function requestResponsibility(status: unknown) {
  switch (status) {
    case "NEW":
    case "REVIEWING":
      return ["Bộ phận dịch vụ", "Đánh giá sự cố và phạm vi bảo hành"];
    case "ACCEPTED":
      return [
        "Bộ phận dịch vụ",
        "Kiểm tra lệnh liên quan trước khi tạo hoặc tiếp tục điều phối",
      ];
    case "COST_REJECTED":
      return [
        "Bộ phận dịch vụ",
        "Xem phản hồi chi phí và thống nhất phương án tiếp theo",
      ];
    case "AWAITING_INFO":
      return ["Khách hàng", "Bổ sung thông tin theo nội dung trao đổi"];
    case "AWAITING_CUSTOMER_APPROVAL":
      return ["Quản trị khách hàng", "Xem và phản hồi đúng phiên bản dự toán"];
    case "PROCESSING":
      return ["Đội ngũ thực hiện", "Theo dõi lệnh công việc và các trở ngại"];
    case "RESOLVED":
      return [
        "Khách hàng / bộ phận dịch vụ",
        "Đọc kết quả, phần còn lại và xác nhận phạm vi đã xử lý",
      ];
    case "CLOSED":
      return ["Đã khép yêu cầu", "Tra cứu kết quả và lịch sử xác nhận"];
    default:
      return ["Xem hồ sơ nguồn", "Kiểm tra trạng thái và lý do đã ghi nhận"];
  }
}
export function recordAge(input: unknown, now = Date.now()) {
  const time = input ? Date.parse(String(input)) : NaN;
  if (!Number.isFinite(time)) return "Chưa có thời điểm tạo";
  const hours = Math.max(0, Math.floor((now - time) / 3_600_000));
  return hours < 1
    ? "Tạo chưa đầy 1 giờ"
    : hours < 24
      ? `Tuổi hồ sơ: ${hours} giờ`
      : `Tuổi hồ sơ: ${Math.floor(hours / 24)} ngày`;
}
export function workOrderSiteId(order: Row) {
  return typeof order.customerSiteId === "string" && order.customerSiteId
    ? order.customerSiteId
    : null;
}
export function isPositiveQuantity(input: unknown) {
  return (
    typeof input === "string" &&
    /^\d+(\.\d+)?$/.test(input) &&
    /[1-9]/.test(input)
  );
}
export function workOrderActionError(error: {
  code?: string;
  status?: number;
  message?: string;
}) {
  if (error.code === "INVENTORY_RESERVATION_HELD")
    return "Công việc đang chờ đối soát giao dịch kho. Nhờ nhân viên kho kiểm tra giao dịch của lệnh này trước khi hoàn tất hoặc hủy; làm mới trang không tự giải quyết giao dịch đang treo.";
  if (error.status === 409)
    return "Hồ sơ vừa thay đổi. Làm mới để kiểm tra trước khi thao tác tiếp.";
  if (error.status === 403)
    return "Tài khoản không có quyền thực hiện thao tác này.";
  return error.message || "Không thể lưu thay đổi.";
}
/** Display only: arithmetic and final totals remain authoritative at the server. */
export function formatServiceMoney(input: unknown, currency = "VND") {
  const text = String(input ?? "");
  if (!/^-?\d+(\.\d+)?$/.test(text)) return "Chưa có số tiền";
  const [whole, fraction] = text.split(".");
  const decimal = fraction?.replace(/0+$/, "");
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}${decimal ? `,${decimal}` : ""} ${currency}`;
}
// Onsite steps refine an active job only. Hold and terminal states take precedence.
function onsiteNextStep(order: Row) {
  const visit = order.onsite as
    | {
        step?: string;
        proposal?: { total?: number; plan?: string };
        ticket?: { requestNo?: string; fulfillmentStatus?: string };
      }
    | undefined;
  if (!visit) return;
  const total = visit.proposal?.total;
  switch (visit.step) {
    case "DIAGNOSIS":
      return ["Đang chẩn đoán", "Kỹ thuật viên kiểm tra nguyên nhân và đề xuất phương án tại máy."];
    case "REVIEW":
      return ["Cần quản lý xem xét", "Mở yêu cầu gốc để xem chẩn đoán và phản hồi phương án tại chỗ."];
    case "QUOTE":
      return [
        "Chờ khách ký báo giá",
        (typeof total === "number" ? formatServiceMoney(total, "VND") + " · " : "") +
          "Chưa cấp vật tư khi khách chưa ký.",
      ];
    case "REJECTED":
      return ["Khách từ chối báo giá", "Kiểm tra lý do từ chối và thống nhất phương án tiếp theo."];
    case "SUBMITTING":
      return ["Đang xác nhận với kho", "Chờ đồng bộ phiếu cấp vật tư của phương án hiện tại."];
    case "WAITING":
      return visit.ticket?.fulfillmentStatus === "FULLY_ISSUED"
        ? ["Kho đã cấp đủ", "Chờ kỹ thuật viên đồng bộ phiếu tại hiện trường."]
        : [
            "Chờ kho cấp linh kiện",
            [
              visit.ticket?.requestNo,
              visit.proposal?.plan || "Kiểm tra số lượng còn thiếu trên phiếu cấp.",
            ]
              .filter(Boolean)
              .join(" · "),
          ];
    case "REORDER":
      return [
        "Cần bổ sung linh kiện",
        "Kiểm tra số lượng đã cấp và đề nghị bổ sung của kỹ thuật viên.",
      ];
    case "READY":
      return ["Sẵn sàng sửa chữa", "Chờ kỹ thuật viên bắt đầu sửa chữa tại máy."];
    case "REPAIR":
      return ["Đang sửa chữa", visit.proposal?.plan || "Theo dõi kết quả sửa chữa và nghiệm thu."];
  }
}

export function workOrderNextStep(order: Row) {
  switch (order.status) {
    case "CREATED":
      return [
        "Phân công người thực hiện",
        "Chọn kỹ thuật viên phù hợp và lên khung giờ dự kiến để bắt đầu xử lý.",
      ];
    case "ASSIGNED":
      return [
        "Chờ kỹ thuật viên nhận việc",
        "Theo dõi phản hồi; có thể phân công lại nếu cần.",
      ];
    case "ACCEPTED":
    case "TRAVELLING":
      return [
        "Theo dõi lịch thực hiện",
        "Kỹ thuật viên đã nhận công việc. Kiểm tra lịch dự kiến và thông tin liên hệ tại địa điểm.",
      ];
    case "IN_PROGRESS":
      return onsiteNextStep(order) ?? [
        "Theo dõi tiến độ xử lý",
        "Theo dõi checklist, phụ tùng và báo cáo trước khi thông báo kết quả cho khách hàng.",
      ];
    case "ON_HOLD":
      return [
        "Kiểm tra lý do tạm dừng",
        "Xem nhật ký công việc, phối hợp kỹ thuật viên và kho để gỡ vướng.",
      ];
    case "COMPLETED":
      return [
        "Kiểm tra kết quả dịch vụ",
        "Đọc báo cáo, kết quả checklist và tình trạng phụ tùng; theo dõi xác nhận tại yêu cầu dịch vụ.",
      ];
    case "CANCELLED":
      return [
        "Kiểm tra yêu cầu liên quan",
        "Xem lý do hủy và trạng thái yêu cầu dịch vụ hoặc công việc bảo trì để quyết định bước tiếp theo.",
      ];
    default:
      return [
        "Kiểm tra trạng thái mới nhất",
        "Làm mới hồ sơ trước khi quyết định thao tác.",
      ];
  }
}

export function customerRequestStep(status: string, type: string) {
  switch (status) {
    case "NEW":
    case "REVIEWING":
      if (type === "MAINTENANCE") return "Bộ phận dịch vụ sẽ xem xét nội dung bảo trì và trao đổi với bạn về lịch thực hiện.";
      if (type === "INSPECTION") return "Bộ phận dịch vụ sẽ xem xét yêu cầu khảo sát.";
      return "Bộ phận dịch vụ sẽ kiểm tra sự cố và phạm vi bảo hành của thiết bị.";
    case "ACCEPTED":
      return "Yêu cầu đã được tiếp nhận. Bạn có thể theo dõi tiến độ tại đây.";
    case "PROCESSING":
      return "Công việc đang được thực hiện. Bạn có thể trao đổi thêm ở bên dưới.";
    case "AWAITING_INFO":
      return "Bổ sung thông tin trong mục Trao đổi để bộ phận dịch vụ tiếp tục xem xét.";
    case "AWAITING_CUSTOMER_APPROVAL":
      return "Kiểm tra nội dung và chi phí trước khi phản hồi dự toán.";
    case "COST_REJECTED":
      return "Bộ phận dịch vụ sẽ xem xét phản hồi của bạn về chi phí.";
    case "RESOLVED":
      return "Xem kết quả thực hiện và xác nhận nếu công việc đã hoàn tất.";
    case "CLOSED":
      return "Bạn có thể xem lại kết quả và lịch sử xử lý của yêu cầu.";
    case "CANCELLED":
    case "REJECTED":
      return "Xem chi tiết trong lịch sử xử lý.";
    default:
      return requestResponsibility(status)[1] + ".";
  }
}
