import { useFormDraft } from '../use-form-draft';
import { serviceLabels } from '../service-detail-data';
import type { ManagerRequest } from './workspace-types';
import { AppliedRequestTerms } from './AppliedRequestTerms';

export default function ManagerAssessmentStep({ request, busy, save }: {
  request: ManagerRequest; busy: boolean; save: (body: object) => Promise<unknown>;
}) {
  const [draft, setDraft] = useFormDraft(`manager-assessment:${request.id}:${request.assessmentVersion ?? 0}`, { cause: '', decision: '', reason: '' });
  return <form className="sm-request-form" onSubmit={e => {
    e.preventDefault();
    if (draft.cause && draft.decision && draft.reason.trim()) void save({ expectedVersion: request.assessmentVersion ?? 0, cause: draft.cause, decision: draft.decision, reason: draft.reason.trim() });
  }}>
    <AppliedRequestTerms policy={request.appliedWarrantyPolicy} />
    <p>Còn thời hạn không đồng nghĩa mọi sự cố đều được bảo hành. Chọn theo nguyên nhân đã xác minh.</p>
    <fieldset disabled={busy} className="sm-request-fields">
      <label>Nguyên nhân thực tế<select required value={draft.cause} onChange={e => setDraft(v => ({ ...v, cause: e.target.value }))}>
        <option value="">Chọn nguyên nhân đã xác minh</option>
        {['MANUFACTURING_DEFECT', 'ACCIDENTAL_DAMAGE', 'LIQUID_INGRESS', 'MISUSE', 'WEAR_AND_TEAR'].map(c => <option key={c} value={c}>{serviceLabels[c] ?? c}</option>)}
      </select></label>
      <label>Kết luận cho sự cố<select required value={draft.decision} onChange={e => setDraft(v => ({ ...v, decision: e.target.value }))}>
        <option value="">Chọn kết luận</option>
        {request.warrantyCheck?.result === 'IN_WARRANTY' && <option value="COVERED">Được bảo hành</option>}
        <option value="NOT_COVERED">Không thuộc phạm vi bảo hành</option>
      </select></label>
      <label className="sm-request-full">Lý do / bằng chứng đã kiểm tra<textarea required maxLength={2000} rows={3} value={draft.reason} onChange={e => setDraft(v => ({ ...v, reason: e.target.value }))} /></label>
    </fieldset>
    <button className="ws-button" disabled={busy || !draft.cause || !draft.decision || !draft.reason.trim()}>Lưu kết luận</button>
  </form>;
}
