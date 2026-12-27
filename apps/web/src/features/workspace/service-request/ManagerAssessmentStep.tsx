import { useFormDraft } from '../use-form-draft';
import { serviceLabels } from '../service-detail-data';
import { asRow } from '../workspace-data';
import type { ManagerRequest } from './workspace-types';

export function AppliedRequestTerms({ policy, recorded = true }: { policy?: Record<string, unknown> | null; recorded?: boolean }) {
  if (!policy) return <p>Hồ sơ chưa ghi nhận bộ điều khoản riêng cho máy.</p>;
  const source = policy.schema === 'seller-warranty.v1' ? asRow(policy.terms) : policy;
  return <div className="sm-request-terms">
    {typeof source.name === 'string' && <strong>{source.name}</strong>}
    {typeof source.terms === 'string' && <p className="sd-prose">{source.terms}</p>}
    {Array.isArray(source.coveredCauses) && <p><b>Nguyên nhân được bảo hành</b> {source.coveredCauses.map(c => serviceLabels[String(c)] ?? String(c)).join(', ')}</p>}
    {typeof source.coverage === 'string' && <p>{source.coverage}</p>}
    {typeof source.scope === 'string' && <p>{source.scope}</p>}
    {typeof source.coveredCauses === 'string' && <p><b>Nguyên nhân được bảo hành</b> {source.coveredCauses}</p>}
    {typeof source.customerTerms === 'string' && <p>{source.customerTerms}</p>}
    {Array.isArray(source.exclusions) && <div><b>Loại trừ</b><ul>{source.exclusions.map((e, i) => <li key={i}>{typeof e === 'string' ? e : String(asRow(e).text ?? asRow(e).reason ?? '')}</li>)}</ul></div>}
    {typeof source.exclusions === 'string' && <p><b>Loại trừ</b> {source.exclusions}</p>}
    {typeof source.notes === 'string' && <p>{source.notes}</p>}
    <small>{recorded ? 'Điều khoản lưu cho đúng thiết bị khi tiếp nhận yêu cầu.' : 'Điều khoản hiện tại của thiết bị; chưa ghi nhận quyết định xử lý.'}</small>
  </div>;
}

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
