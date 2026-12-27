import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api/client';
import { getSessionGeneration } from '../../../auth/session';
import { DirectoryPicker } from '../../../routes/registration-shared';
import type { Page } from '../../../types/domain';
import { DispatchCalendar } from './DispatchCalendar';
import { useDispatchCalendar } from './use-dispatch-calendar';
import { useFormDraft } from '../use-form-draft';
import { instant, todayVN, vnLocal } from './dispatch-calendar';
import { useWorkspaceMutation } from './workspace-mutation';
import { activeOrderStatuses, type ManagerOrder, type ManagerRequest } from './workspace-types';

export default function ManagerDispatchStep({ request, order, inspection = false, address, changed, actions, activityChanged }: {
  request: ManagerRequest; actions?: ReactNode; order?: ManagerOrder; inspection?: boolean; address?: string; changed: () => Promise<unknown>; activityChanged?: (busy: boolean) => void;
}) {
  const generation = getSessionGeneration();
  const mutation = useWorkspaceMutation(`dispatch:${request.id}`);
  const [draft, setDraft] = useFormDraft(`manager-dispatch:${request.id}:${inspection ? 'inspection' : 'repair'}`, {
    technicianId: '', day: '', start: '', end: '', notes: '',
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
  const ready = Boolean(draft.technicianId);
  const [openedAt] = useState(() => Date.now());
  const savedStart = draft.day || draft.start || !current?.scheduledStart ? draft.start : vnLocal(Date.parse(current.scheduledStart));
  const savedEnd = draft.day || draft.start || !current?.scheduledEnd ? draft.end : vnLocal(Date.parse(current.scheduledEnd));
  const [timeEdited, setTimeEdited] = useState(false);
  const staleDraft = !timeEdited && instant(savedStart) < openedAt;
  const start = staleDraft ? '' : savedStart;
  const end = staleDraft ? '' : savedEnd;
  const schedule = useDispatchCalendar(draft.technicianId, current?.id, {
    day: draft.day || start.slice(0, 10) || todayVN(), start, end,
  });
  async function submit(e: FormEvent) {
    e.preventDefault(); setError('');
    if (!request.branchId || !ready || !schedule.valid || (assign && !current?.allowedActions.includes('assign'))) return;
    if (instant(start) < Date.now()) {
      setError('Giờ bắt đầu đã qua. Vui lòng chọn giờ khác.');
      return;
    }
    const times = {
      scheduledStart: new Date(instant(start)).toISOString(),
      scheduledEnd: new Date(instant(end)).toISOString(),
      technicianId: draft.technicianId,
    };
    const path = current ? `/work-orders/${current.id}/assign` : '/work-orders/quick-dispatch';
    const notes = draft.notes.trim();
    const body = current ? { ...times, ...(notes ? { note: notes } : {}) } : {
      ...times, serviceRequestId: request.id, type: request.onsite ? 'REPAIR' : inspection ? 'INSPECTION' : draft.type,
      description: request.description || '', ...(notes ? { dispatchNotes: notes } : {}),
    };
    const result = await mutation.execute<ManagerOrder>('workorders', path, 'POST', body,
      current?.status ?? '', changed, cause => {
        if (cause.code === 'TECHNICIAN_SCHEDULE_CONFLICT') schedule.refresh();
      });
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
    if (!ready || !schedule.valid || preflightLock.current || checking || mutation.busy || mutation.pending) return;
    preflightLock.current = true;
    setChecking(true);
    try {
      const rows = await api.workorders<Page<ManagerOrder>>(`/work-orders?serviceRequestId=${request.id}&status=${activeOrderStatuses}&pageSize=20`);
      if (generation !== getSessionGeneration()) return;
      if (!current && rows.items.length) { setCreated(rows.items[0]); await changed(); return; }
      await submit(e);
    } catch { if (generation === getSessionGeneration()) setError('Chưa kiểm tra được lệnh liên quan. Thử lại trước khi gửi.'); }
    finally { preflightLock.current = false; if (generation === getSessionGeneration()) setChecking(false); }
  }
  const busy = mutation.busy || checking;
  return <div className="sm-dispatch">
    {inspection && <p>Khảo sát để làm rõ nguyên nhân, chưa thực hiện sửa chữa.</p>}
    {current?.status === 'CREATED' && <p>Đã tạo lệnh {current.workOrderNo}. Tiếp tục phân công trên lệnh này.</p>}
    <p className="sm-dispatch-address"><strong>Địa điểm phục vụ</strong> {address || 'Chưa ghi nhận địa chỉ; kiểm tra hồ sơ thiết bị.'}</p>
    {!request.branchId ? <><p role="status">Cần quản trị viên doanh nghiệp phân bổ chi nhánh trước khi điều phối.</p><div className="sm-request-actions">{actions}</div></> : current && !current.allowedActions.includes('assign') ? <p>Đã có lệnh <Link to={`/app/work-orders/${current.id}`}>{current.workOrderNo}</Link>. Làm mới để xem tiến độ.</p> : <form className="sm-request-form" onSubmit={submitChecked}>
      <fieldset disabled={busy || mutation.pending} className="sm-request-fields">
        {!assign && !inspection && !request.onsite && <label>Loại công việc<select value={draft.type} onChange={e => setDraft(v => ({ ...v, type: e.target.value }))}>
          <option value="REPAIR">Sửa chữa</option>
          {(request.warrantyCheck?.result === 'IN_WARRANTY' && request.coverageAssessment?.decision !== 'NOT_COVERED') && <option value="WARRANTY">Bảo hành</option>}
          <option value="MAINTENANCE">Bảo trì</option>
        </select></label>}
        <div className="sm-request-full sm-dispatch-choice">
          <h3 className="sm-dispatch-title"><span>1</span>Chọn kỹ thuật viên</h3>
          <DirectoryPicker label="Kỹ thuật viên cùng chi nhánh" area="workorders" path={`/technicians?branchId=${request.branchId}`} selected={draft.technicianId} onChange={technicianId => setDraft(v => ({ ...v, technicianId }))} />
        </div>
        {ready && <>
          <div className="sm-request-full sm-dispatch-choice">
            <h3 className="sm-dispatch-title"><span>2</span>Xếp lịch dự kiến</h3>
            <DispatchCalendar state={schedule}
              change={selection => { setTimeEdited(true); setError(''); setDraft(v => ({ ...v, ...selection })); }} />
            <Link to={`/app/technicians/${draft.technicianId}`}>Xem hồ sơ và kỹ năng →</Link>
          </div>
          <label className="sm-request-full">
            <span className="sm-dispatch-title"><span>3</span>{inspection ? 'Mục tiêu khảo sát / ghi chú' : 'Ghi chú điều phối'} (tùy chọn)</span>
            <textarea rows={2} maxLength={2000} value={draft.notes} onChange={e => setDraft(v => ({ ...v, notes: e.target.value }))} />
          </label>
        </>}
      </fieldset>
      <div className="sm-request-actions sm-dispatch-actions">
        {ready && <button type="submit" className="ws-button ws-button--primary" disabled={busy || mutation.pending || !schedule.valid}>
          {busy ? 'Đang xử lý…' : assign ? 'Phân công kỹ thuật viên' : 'Tạo lệnh & phân công'}
        </button>}
        {!current && actions}
      </div>
    </form>}
    {(error || mutation.error) && <p role="alert">{error || mutation.error}</p>}
    {mutation.pending && <div role="status"><p>Đang giữ kết quả lần gửi trước để tránh tạo trùng lệnh.</p><button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={() => void reconcile()}>Kiểm tra lệnh đã tạo</button></div>}
  </div>;
}
