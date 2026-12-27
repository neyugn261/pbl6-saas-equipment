import { Check, CircleStop } from "lucide-react";
import type { RequestDetail, RequestStatus } from "../../types/domain";
import { customerRequestStep } from "./service-detail-data";

const stages = ["Đã gửi", "Tiếp nhận", "Đang xử lý", "Hoàn thành", "Đã đóng"];
const progress: Record<RequestStatus, [number, string]> = {
  NEW: [1, "Chờ tiếp nhận"],
  REVIEWING: [1, "Đang xem xét yêu cầu"],
  AWAITING_INFO: [1, "Cần bạn phản hồi"],
  AWAITING_CUSTOMER_APPROVAL: [1, "Dự toán cần duyệt"],
  COST_REJECTED: [1, "Đang chờ phương án mới"],
  ACCEPTED: [1, "Đã tiếp nhận"],
  PROCESSING: [2, "Đang thực hiện"],
  RESOLVED: [3, "Đã có kết quả"],
  CLOSED: [4, "Hồ sơ đã đóng"],
  REJECTED: [1, "Yêu cầu bị từ chối"],
  CANCELLED: [1, "Yêu cầu đã hủy"],
};

export function CustomerRequestProgress({ request, onReply, onEstimate }: {
  request: RequestDetail;
  onReply: () => void;
  onEstimate: () => void;
}) {
  const { status, type, allowedActions } = request;
  const [current, title] = progress[status];
  const replied = status === 'AWAITING_INFO' && request.infoRequest?.responded;
  const stopped = status === "REJECTED" || status === "CANCELLED";
  const labels = stopped ? [stages[0], title] : stages;
  return (
    <>
      <ol className="cr-progress" aria-label="Tiến độ yêu cầu">
        {labels.map((label, index) => {
          const done = index < current || status === "CLOSED";
          const state = done ? "done" : stopped ? "stopped" : index === current ? "current" : "pending";
          return (
            <li key={label} data-state={state} aria-current={index === current ? "step" : undefined}>
              <span aria-hidden="true">{done ? <Check size={15}/> : stopped ? <CircleStop size={15}/> : index + 1}</span>
              {label}
            </li>
          );
        })}
      </ol>
      <div className="customer-request-next">
        <div>
          {!stopped && <strong>{replied ? 'Đã gửi thông tin bổ sung' : title}</strong>}
          <p>{replied ? 'Nhà cung cấp sẽ kiểm tra phản hồi. Bạn vẫn có thể bổ sung thêm.' : customerRequestStep(status, type)}</p>
        </div>
        {status === "AWAITING_INFO" && allowedActions?.includes("submit-info") &&
          <button type="button" className="ws-button ws-button--primary" onClick={onReply}>{replied ? 'Bổ sung thêm' : 'Trả lời ngay'}</button>}
        {status === "AWAITING_CUSTOMER_APPROVAL" &&
          <button type="button" className="ws-button ws-button--primary" onClick={onEstimate}>Xem dự toán</button>}
      </div>
    </>
  );
}
