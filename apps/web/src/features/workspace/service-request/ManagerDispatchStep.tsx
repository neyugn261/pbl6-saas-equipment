import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api/client';
import { getSessionGeneration } from '../../../auth/session';
import { DirectoryPicker } from '../../../routes/registration-shared';
import type { Page } from '../../../types/domain';
import TechnicianSchedule from '../TechnicianSchedule';
import { useFormDraft } from '../use-form-draft';
import { formatDate } from '../workspace-data';
import { useWorkspaceMutation } from './workspace-mutation';
import { activeOrderStatuses, type ManagerOrder, type ManagerRequest } from './workspace-types';

export default function ManagerDispatchStep({ request, order, inspection = false, address, changed, activityChanged }: {
  request: ManagerRequest; order?: ManagerOrder; inspection?: boolean; address?: string; changed: () => Promise<unknown>; activityChanged?: (busy: boolean) => void;
}) {
  const generation = getSessionGeneration();
  const mutation = useWorkspaceMutation(`dispatch:${request.id}`);
  const [draft, setDraft] = useFormDraft(`manager-dispatch:${request.id}:${inspection ? 'inspection' : 'repair'}`, {
    technicianId: '', start: '', end: '', notes: '', later: false,
    type: inspection ? 'INSPECTION' : request.coverageAssessment?.decision === 'COVERED' || request.warrantyCheck?.result === 'IN_WARRANTY' && !request.coverageAssessment ? 'WARRANTY' : request.type === 'MAINTENANCE' ? 'MAINTENANCE' : 'REPAIR',
  });
  const [error, setError] = useState('');
  const [created, setCreated] = useState<ManagerOrder>();
  const [checking, setChecking] = useState(false);
  const preflightLock = useRef(false);
  useEffect(() => {
    activityChanged?.(mutation.busy || mutation.pending || checking);
    return () => activityChanged?.(false);
  }, [activityChanged, mutation.busy, mutation.pending, checking]);
  const current = order ?? created;
  const assign = Boolean(current);
  async function submit(e: FormEvent) {
    e.preventDefault(); setError('');
    if (!request.branchId || (assign && !current?.allowedActions.includes('assign'))) return;
    const toDate = (s: string) => new Date(`${s}+07:00`);
    if (Boolean(draft.start) !== Boolean(draft.end) || draft.start && (!Number.isFinite(toDate(draft.start).getTime()) || !Number.isFinite(toDate(draft.end).getTime()) || toDate(draft.end) <= toDate(draft.start))) {
      setError('Chọn đủ khoảng lịch, giờ kết thúc phải sau giờ bắt đầu.'); return;
    }
    const schedule = draft.start ? { scheduledStart: toDate(draft.start).toISOString(), scheduledEnd: toDate(draft.end).toISOString() } : {};
    const path = current ? `/work-orders/${current.id}/assign` : '/work-orders';
    const body = current ? { technicianId: draft.technicianId, ...(draft.notes.trim() ? { note: draft.notes.trim() } : {}) } : {
      serviceRequestId: request.id, type: request.onsite ? 'REPAIR' : inspection ? 'INSPECTION' : draft.type, ...schedule,
      description: [request.description, draft.notes.trim() ? `Ghi chú điều phối: ${draft.notes.trim()}` : ''].filter(Boolean).join(String.fromCharCode(10, 10)),
    };
    const result = await mutation.execute<ManagerOrder>('workorders', path, 'POST', body, current?.status ?? '', changed, undefined, !current && !draft.later ? async () => {
      // Compose the existing endpoints. Creation is durable even if assignment fails.
      const createdOrder = await api.workorders<ManagerOrder>('/work-orders', { method: 'POST', body });
      if (generation !== getSessionGeneration()) return createdOrder;
      setCreated(createdOrder);
      try {
        return await api.workorders<ManagerOrder>(`/work-orders/${createdOrder.id}/assign`, { method: 'POST', body: { technicianId: draft.technicianId, ...(draft.notes.trim() ? { note: draft.notes.trim() } : {}) } });
      } catch (cause) {
        if (generation === getSessionGeneration()) await changed().catch(() => {});
        throw cause;
      }
    } : undefined);
    if (result && getSessionGeneration() === generation) setCreated(result.value);
  }
  async function reconcile() {
    await mutation.reconcile(async pending => {
      const rows = await api.workorders<Page<ManagerOrder>>(`/work-orders?serviceRequestId=${request.id}&status=${activeOrderStatuses}&pageSize=20`);
      const known = rows.items[0];
      if (generation !== getSessionGeneration()) return false;
      if (known) setCreated(known);
      await changed();
      return Boolean(known && (!pending.path.endsWith('/assign') || known.currentTechnicianId === draft.technicianId));
    });
  }
  async function submitChecked(e: FormEvent) {
    e.preventDefault();
    if (preflightLock.current || checking || mutation.busy || mutation.pending) return;
    preflightLock.current = true;
    setChecking(true);
    try {
      const rows = await api.workorders<Page<ManagerOrder>>(`/work-orders?serviceRequestId=${request.id}&status=${activeOrderStatuses}&pageSize=20`);
      if (generation !== getSessionGeneration()) return;
      if (!order && rows.items.length) { setCreated(rows.items[0]); await changed(); return; }
      await submit(e);
    } catch { if (generation === getSessionGeneration()) setError('Chưa kiểm tra được lệnh liên quan. Thử lại trước khi gửi.'); }
    finally { preflightLock.current = false; if (generation === getSessionGeneration()) setChecking(false); }
  }
  const busy = mutation.busy || checking;
  return <div>
    <p>{inspection ? 'Khảo sát để làm rõ nguyên nhân, chưa thực hiện sửa chữa.' : 'Phạm vi và thiết bị lấy từ yêu cầu đã tiếp nhận.'}</p>
    {current?.status === 'CREATED' && <p>Đã tạo lệnh {current.workOrderNo}. Tiếp tục phân công trên lệnh này.</p>}
    <p><strong>Địa điểm phục vụ:</strong> {address || 'Chưa ghi nhận địa chỉ; kiểm tra hồ sơ thiết bị.'}</p>
    {!request.branchId ? <p role="status">Cần quản trị viên doanh nghiệp phân bổ chi nhánh trước khi điều phối.</p> : current && !current.allowedActions.includes('assign') ? <p>Đã có lệnh <Link to={`/app/work-orders/${current.id}`}>{current.workOrderNo}</Link>. Làm mới để xem tiến độ.</p> : <form className="sm-request-form" onSubmit={submitChecked}>
      <fieldset disabled={busy || mutation.pending} className="sm-request-fields">
        {!assign && !inspection && !request.onsite && <label>Loại công việc<select value={draft.type} onChange={e => setDraft(v => ({ ...v, type: e.target.value }))}>
          <option value="REPAIR">Sửa chữa</option>
          {(request.warrantyCheck?.result === 'IN_WARRANTY' && request.coverageAssessment?.decision !== 'NOT_COVERED') && <option value="WARRANTY">Bảo hành</option>}
          <option value="MAINTENANCE">Bảo trì</option>
        </select></label>}
        {!assign && <label className="sm-request-check sm-request-full"><input type="checkbox" checked={draft.later} onChange={e => setDraft(v => ({ ...v, later: e.target.checked }))} />Tạo lệnh, phân công sau</label>}
        {(assign || !draft.later) && <div className="sm-request-full"><DirectoryPicker label="Kỹ thuật viên cùng chi nhánh" area="workorders" path={`/technicians?branchId=${request.branchId}`} selected={draft.technicianId} onChange={technicianId => setDraft(v => ({ ...v, technicianId }))} />
          {draft.technicianId && <details><summary>Xem lịch của kỹ thuật viên</summary><TechnicianSchedule technicianId={draft.technicianId} excludeOrderId={current?.id} /><Link to={`/app/technicians/${draft.technicianId}`}>Xem hồ sơ và kỹ năng →</Link></details>}
        </div>}
        {!assign && <>
          <label>Bắt đầu dự kiến (giờ Việt Nam)<input type="datetime-local" value={draft.start} onChange={e => setDraft(v => ({ ...v, start: e.target.value }))} /></label>
          <label>Kết thúc dự kiến (giờ Việt Nam)<input type="datetime-local" value={draft.end} onChange={e => setDraft(v => ({ ...v, end: e.target.value }))} /></label>
        </>}
        {assign && <p>Lịch hiện tại: {formatDate(current?.scheduledStart, true)} — {formatDate(current?.scheduledEnd, true)}. Điều chỉnh lịch trong chi tiết lệnh nếu cần.</p>}
        <label className="sm-request-full">{inspection ? 'Mục tiêu khảo sát / ghi chú' : 'Ghi chú điều phối'}<textarea rows={3} maxLength={2000} value={draft.notes} onChange={e => setDraft(v => ({ ...v, notes: e.target.value }))} /></label>
      </fieldset>
      <p className="sd-muted">Trạng thái sẵn sàng chưa bảo đảm trống lịch. Lịch nhập theo giờ Việt Nam (UTC+7).</p>
      <button className="ws-button" disabled={busy || mutation.pending || (!draft.later || assign) && !draft.technicianId}>{busy ? 'Đang xử lý…' : assign ? 'Phân công kỹ thuật viên' : draft.later ? 'Tạo lệnh, phân công sau' : 'Tạo lệnh & phân công'}</button>
    </form>}
    {(error || mutation.error) && <p role="alert">{error || mutation.error}</p>}
    {mutation.pending && <div role="status"><p>Đang giữ kết quả lần gửi trước để tránh tạo trùng lệnh.</p><button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={() => void reconcile()}>Kiểm tra lệnh đã tạo</button></div>}
  </div>;
}
