import type { ManagerOrder, ManagerRequest, WarrantyLookup } from './workspace-types';

export const requestStages = ['Tiếp nhận', 'Phương án', 'Điều phối', 'Thực hiện', 'Xác nhận'];
export type WorkspaceStep = {
  kind: 'blocked' | 'finished' | 'review' | 'warranty' | 'assessment' | 'accept' | 'estimate' | 'waiting-info' | 'dispatch' | 'assign' | 'working' | 'result' | 'readonly';
  stage: number; title: string; detail: string; action?: string;
};
export function showDispatchForm(kind: WorkspaceStep['kind'] | undefined, view: string, pending: boolean) {
  if (kind === 'waiting-info') return false;
  if (pending) return true;
  if (view) return view === 'inspection';
  return kind === 'assign' || kind === 'dispatch';
}

export function resolveRequestStep({ request: r, orders, ordersError, ordersLoading, pending }: {
  request: ManagerRequest; orders: ManagerOrder[]; ordersError?: string; ordersLoading?: boolean; pending?: boolean;
}): WorkspaceStep {
  const allows = (a: string) => r.allowedActions.includes(a);
  if (r.status === 'AWAITING_INFO') return {
    kind: 'waiting-info', stage: 1,
    title: r.infoRequest?.responded ? 'Kiểm tra thông tin bổ sung' : 'Chờ khách hàng bổ sung',
    detail: 'Bạn có thể xác nhận khi đã đủ căn cứ xử lý, kể cả khi khách chưa trả lời hết các mục.',
  };
  if (pending) return { kind: 'blocked', stage: 0, title: 'Cần kiểm tra kết quả lần gửi trước', detail: 'Đã giữ nội dung và khóa gửi thêm. Kiểm tra hồ sơ để tiếp tục từ phần đã được ghi nhận.' };
  if (['CLOSED', 'CANCELLED', 'REJECTED'].includes(r.status)) return { kind: 'finished', stage: 4, title: r.status === 'CLOSED' ? 'Yêu cầu đã hoàn tất' : 'Yêu cầu đã kết thúc', detail: 'Xem kết quả, lý do và lịch sử xử lý bên dưới.' };
  if (ordersError || ordersLoading) return { kind: 'blocked', stage: 2, title: ordersError ? 'Chưa kiểm tra được lệnh liên quan' : 'Đang kiểm tra lệnh liên quan', detail: 'Cần xác định lệnh đang mở trước khi thực hiện bước tiếp theo.' };
  const order = orders[0];
  if (order) {
    const inspection = order.type === 'INSPECTION';
    if (order.status === 'CREATED' && order.allowedActions.includes('assign')) return { kind: 'assign', stage: inspection ? 1 : 2, title: inspection ? 'Phân công khảo sát' : 'Phân công kỹ thuật viên', detail: 'Lệnh đã được tạo. Chọn người và lịch cho lệnh hiện có.' };
    return { kind: 'working', stage: inspection ? 1 : 3, title: inspection ? 'Theo dõi khảo sát tại máy' : 'Theo dõi công việc', detail: order.status === 'ON_HOLD' ? 'Công việc đang tạm dừng. Xem lý do và xử lý trở ngại trong lệnh.' : 'Kỹ thuật viên tiếp tục nhận việc và cập nhật kết quả trên ứng dụng hiện có.' };
  }
  if (r.activeWorkOrderId || r.status === 'PROCESSING') return { kind: 'blocked', stage: 3, title: 'Đang đồng bộ lệnh công việc', detail: 'Chưa đủ dữ liệu để tiếp tục. Làm mới hồ sơ hoặc mở lệnh đã liên kết; không tạo lệnh mới.' };
  if (r.status === 'RESOLVED') return { kind: 'result', stage: 4, title: 'Chờ khách hàng xác nhận kết quả', detail: r.resolutionResult === 'PARTIALLY_RESOLVED' ? 'Công việc mới xử lý một phần. Cần làm rõ phần còn lại với khách hàng.' : 'Khách hàng xem kết quả và xác nhận hoặc yêu cầu xử lý tiếp trên portal.' };
  if (r.onsite && r.status === 'REVIEWING' && r.warrantyCheck) return {
    kind: 'dispatch', stage: 2, title: 'Phân công kiểm tra tại hiện trường',
    detail: 'Đã kiểm tra thời hạn. Kỹ thuật viên sẽ xác định phạm vi bảo hành sau khi kiểm tra thiết bị.',
  };
  if (r.status === 'ACCEPTED') return { kind: 'dispatch', stage: 2, title: r.resolutionResult === 'UNRESOLVED' ? 'Xếp lịch xử lý tiếp' : 'Xếp lịch & phân công', detail: r.branchId ? 'Phương án đã được tiếp nhận. Tạo lệnh và phân công trong một biểu mẫu.' : 'Chưa có chi nhánh phụ trách. Liên hệ quản trị viên doanh nghiệp để phân bổ hồ sơ.' };
  if (r.status === 'AWAITING_CUSTOMER_APPROVAL' || r.liveEstimate) return { kind: 'estimate', stage: 1, title: r.liveEstimate?.status === 'DRAFT' ? 'Hoàn thiện báo giá' : 'Chờ khách hàng duyệt báo giá', detail: 'Theo dõi đúng phiên bản và thời hạn. Chỉ điều phối sửa chữa sau khi khách chấp thuận chi phí.' };
  if (allows('review')) return { kind: 'review', stage: 0, title: 'Tiếp nhận thông tin sự cố', detail: 'Đọc mô tả, thông tin máy và bảo hành. Bắt đầu xử lý sẽ ghi nhận kết quả kiểm tra vào hồ sơ.', action: 'Bắt đầu xử lý' };
  if (!r.warrantyCheck && allows('warranty-check')) return { kind: 'warranty', stage: 1, title: 'Kiểm tra bảo hành để chọn phương án', detail: 'Cần ghi nhận kết quả kiểm tra bảo hành trước khi tiếp tục.', action: 'Kiểm tra bảo hành' };
  if (r.assessmentRequired && !r.coverageAssessment && allows('assess-warranty')) return { kind: 'assessment', stage: 1, title: 'Xác định phạm vi bảo hành của sự cố', detail: r.warrantyCheck?.result === 'IN_WARRANTY' ? 'Đối chiếu nguyên nhân thực tế với điều khoản đã áp dụng cho máy.' : 'Ghi nhận nguyên nhân và căn cứ không thuộc bảo hành trước khi thống nhất chi phí.' };
  if (allows('accept')) return { kind: 'accept', stage: 1, title: 'Sự cố đủ điều kiện tiếp nhận', detail: r.coverageAssessment?.reason || 'Hồ sơ đáp ứng điều kiện tiếp nhận theo kết quả bảo hành đã ghi nhận.', action: 'Tiếp nhận & xếp lịch' };
  if (allows('create-estimate') || allows('edit-estimate')) return { kind: 'estimate', stage: 1, title: 'Thống nhất phạm vi và chi phí', detail: r.coverageAssessment?.decision === 'NOT_COVERED' ? `Sự cố không thuộc bảo hành: ${r.coverageAssessment.reason}` : 'Lập báo giá khi đã đủ căn cứ về công việc cần thực hiện.' };
  return { kind: 'readonly', stage: 1, title: 'Đối chiếu hồ sơ trước khi tiếp tục', detail: r.nextAction || 'Chưa có thao tác phù hợp. Kiểm tra thông tin bảo hành, quyền và dữ liệu hồ sơ.' };
}

export function warrantyLabel(result?: WarrantyLookup['result'], explicitlyNone = false) {
  return result === 'IN_WARRANTY' ? 'Còn thời hạn bảo hành' : result === 'OUT_OF_WARRANTY' ? 'Ngoài thời hạn bảo hành' : result === 'NO_WARRANTY' ? explicitlyNone ? 'Không kèm bảo hành' : 'Chưa ghi nhận bảo hành' : 'Chưa kiểm tra được bảo hành';
}
