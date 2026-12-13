import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../../../api/client';
import { getSessionGeneration } from '../../../auth/session';
import EstimatePartPicker from '../../inventory/EstimatePartPicker';
import { applyPriceChanges, blankLine, changeLineType, editableLines, estimateLineBody, lineFromPart, partLineProblem, priceChanges, refreshLinePrices, type CatalogPart, type EstimateLine } from '../../inventory/estimate-part-lines';
import EstimateReview from '../EstimateReview';
import { formatServiceMoney, serviceLabels } from '../service-detail-data';
import { useFormDraft } from '../use-form-draft';
import { formatDate } from '../workspace-data';
import { mutationError, useWorkspaceMutation } from './workspace-mutation';
import type { ManagerEstimate, ManagerRequest } from './workspace-types';

const estimateSignature = (rows: ManagerEstimate[]) => JSON.stringify(rows.map(r => ({ id: r.id, status: r.status, revisionNo: r.revisionNo, validUntil: r.validUntil, notes: r.notes, items: r.items })));

export default function ManagerEstimateStep({ request, estimates, modelId, equipmentSummary, changed, activityChanged }: {
  request: ManagerRequest; estimates: ManagerEstimate[]; modelId?: string; equipmentSummary?: string; changed: () => Promise<unknown>; activityChanged?: (busy: boolean) => void;
}) {
  const generation = getSessionGeneration();
  const mutation = useWorkspaceMutation(`estimate:${request.id}`);
  // Keep the existing draft key/shape so drafts entered before this UI remain recoverable.
  const [draft, setDraft, draftStatus] = useFormDraft(`estimate:${request.id}`, {
    selected: '', createOpen: false, items: [blankLine()], validUntil: '', notes: '', submissionPending: false, submissionConfirmed: false,
  });
  const [localRows, setLocalRows] = useState<{ source: ManagerEstimate[]; rows: ManagerEstimate[] }>();
  const rows = localRows?.source === estimates ? localRows.rows : estimates;
  const latest = rows[0];
  const live = rows.find(e => ['DRAFT', 'SENT', 'APPROVED'].includes(e.status));
  const [review, setReview] = useState(false);
  const [editingPrices, setEditingPrices] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState('');
  const confirmation = useRef<HTMLDialogElement>(null);
  const [remove, setRemove] = useState(false);
  const busy = mutation.busy || editingPrices;
  const uncertain = mutation.pending || draft.submissionPending;
  useEffect(() => { activityChanged?.(busy || uncertain); return () => activityChanged?.(false); }, [activityChanged, busy, uncertain]);
  const allows = (a: string) => request.allowedActions.includes(a);
  const editorAllowed = draft.selected ? live?.id === draft.selected && live.status === 'DRAFT' && allows('edit-estimate') : !live && allows('create-estimate');
  const editor = draft.createOpen && editorAllowed;
  const preview = live?.status === 'DRAFT' && !editor;
  async function reload() {
    const data = await api.requestsLive<ManagerEstimate[]>(`/service-requests/${request.id}/estimates`);
    if (generation !== getSessionGeneration()) return;
    setLocalRows({ source: estimates, rows: data });
    await changed();
    return data;
  }
  async function openEditor(source?: ManagerEstimate, copy = false) {
    if (busy || uncertain) return;
    let lines = source ? editableLines(source.items) : [blankLine()];
    setError(''); setNotice(''); setReview(false);
    setEditingPrices(true);
    try {
      const ids = [...new Set(lines.flatMap(l => l.partId ? [l.partId] : []))];
      if (ids.length) {
        const parts = await api.inventory<{ items: CatalogPart[] }>(`/parts?ids=${ids.join(',')}&pageSize=100`);
        if (generation !== getSessionGeneration()) return;
        const updated = refreshLinePrices(lines, parts.items); lines = updated.lines;
        setNotice(updated.unavailable ? 'Có phụ tùng ngừng hoạt động hoặc chưa có giá. Chọn lại trước khi lưu.' : updated.changed ? 'Đã cập nhật giá chuẩn từ kho. Kiểm tra lại trước khi gửi.' : 'Đã đối chiếu giá phụ tùng hiện tại.');
      }
      if (generation !== getSessionGeneration()) return;
      setDraft({ ...draft, selected: copy ? '' : source?.id ?? '', createOpen: true, items: lines, notes: source?.notes ?? '', validUntil: copy ? '' : source?.validUntil?.slice(0, 10) ?? '' });
    } catch (cause) { if (generation === getSessionGeneration()) setError(`Chưa mở được bản soạn: ${mutationError(cause)}`); }
    finally { if (generation === getSessionGeneration()) setEditingPrices(false); }
  }
  async function act(path: string, method: string, body?: unknown) {
    if (draft.submissionPending) return;
    const result = await mutation.execute<ManagerEstimate>('requestsLive', path, method, body, estimateSignature(rows), reload, cause => {
      if (cause.code === 'ESTIMATE_PART_PRICE_CHANGED') {
        setDraft(v => ({ ...v, items: applyPriceChanges(v.items, priceChanges(cause.details)) }));
        setNotice('Giá chuẩn đã thay đổi. Kiểm tra giá mới và lưu nháp lại.');
        setReview(false);
      }
    });
    if (result && generation === getSessionGeneration()) {
      setDraft(v => ({ ...v, selected: '', createOpen: false }));
      setReview(false); setRemove(false); confirmation.current?.close();
      setReceipt(path.endsWith('/send') ? 'Đã gửi báo giá. Đang chờ khách hàng phản hồi.' : 'Đã lưu thay đổi báo giá.');
    }
    return result;
  }
  async function save(e: FormEvent) {
    e.preventDefault(); setError('');
    const problem = draft.items.map(partLineProblem).find(Boolean);
    if (problem) { setError(problem); return; }
    if (draft.items.some(i => !i.description.trim() || !Number.isFinite(Number(i.quantity)) || Number(i.quantity) <= 0 || !Number.isFinite(Number(i.unitPrice)) || Number(i.unitPrice) < 0)) { setError('Kiểm tra mô tả, số lượng và đơn giá từng hạng mục.'); return; }
    const result = await act(draft.selected ? `/service-requests/estimates/${draft.selected}` : `/service-requests/${request.id}/estimates`, draft.selected ? 'PUT' : 'POST', {
      currency: 'VND', ...(draft.validUntil ? { validUntil: draft.validUntil } : {}), notes: draft.notes.trim(), items: draft.items.map(estimateLineBody),
    });
    if (result) setReview(true);
  }
  async function reconcile() {
    if (draft.submissionPending) {
      try {
        await reload();
        if (generation !== getSessionGeneration()) return;
        if (draft.submissionConfirmed) setDraft(v => ({ ...v, selected: '', createOpen: false, submissionPending: false, submissionConfirmed: false }));
        else setError('Nháp cũ có lần gửi chưa rõ kết quả. Đối chiếu phiên bản đã tải; chưa gửi lại thao tác.');
      } catch (cause) { setError(mutationError(cause)); }
      return;
    }
    await mutation.reconcile(async pending => {
      const loaded = await reload();
      if (loaded && estimateSignature(loaded) !== pending.before) {
        setDraft(v => ({ ...v, selected: '', createOpen: false }));
        return true;
      }
      return false;
    });
  }
  const setLine = (i: number, line: EstimateLine) => setDraft(v => ({ ...v, items: v.items.map((old, j) => i === j ? line : old) }));
  return <div className="sm-request-estimate">
    {receipt && <p role="status" className="sd-feedback">{receipt}</p>}
    {latest?.status === 'EXPIRED' && <p className="sm-request-warning">Báo giá phiên bản {latest.revisionNo} đã hết hạn. Lập bản mới, kiểm tra giá và chọn lại thời hạn trước khi gửi khách duyệt.</p>}
    {latest?.status === 'REJECTED' && <p className="sm-request-warning">Khách đã từ chối báo giá phiên bản {latest.revisionNo}. Đọc lý do trong trao đổi trước khi lập phương án mới.</p>}
    {!editor && !live && allows('create-estimate') && <button className="ws-button" disabled={busy || uncertain} onClick={() => void openEditor(latest, Boolean(latest))}>{latest ? 'Lập báo giá mới' : 'Lập báo giá'}</button>}
    {editor && <form className="sm-request-form" onSubmit={save}>
      <h3>{draft.selected ? 'Chỉnh sửa bản nháp' : 'Soạn báo giá'}</h3>
      <fieldset disabled={busy || uncertain}>
        <div className="sm-request-fields">
          <label>Hiệu lực đến<input type="date" value={draft.validUntil} onChange={e => setDraft(v => ({ ...v, validUntil: e.target.value }))} /></label>
          <label>Phạm vi / điều khoản gửi khách<textarea rows={3} value={draft.notes} onChange={e => setDraft(v => ({ ...v, notes: e.target.value }))} /></label>
        </div>
        {draft.items.map((line, i) => <fieldset key={i} className="sm-request-estimate-line">
          <legend>Hạng mục {i + 1}</legend>
          <div className="sm-request-fields">
            <label>Nhóm chi phí<select value={line.itemType} onChange={e => setLine(i, changeLineType(line, e.target.value))}>{['LABOR', 'PART', 'TRAVEL', 'OTHER'].map(t => <option key={t} value={t}>{serviceLabels[t] ?? t}</option>)}</select></label>
            {line.itemType === 'PART' ? <div><span>Phụ tùng từ danh mục kho</span><EstimatePartPicker modelId={modelId} selectedId={line.partId} selectedLabel={line.partId ? line.description : undefined} unit={line.partUnit} disabled={busy || uncertain} onSelect={p => setLine(i, lineFromPart(line, p))} /></div> : <label>Mô tả hạng mục<input required maxLength={255} value={line.description} onChange={e => setLine(i, { ...line, description: e.target.value })} /></label>}
            <label>Số lượng{line.partUnit ? ` (${line.partUnit})` : ''}<input type="number" required min={line.allowFractional === false ? '1' : '0.01'} step={line.allowFractional === false ? '1' : '0.01'} value={line.quantity} onChange={e => setLine(i, { ...line, quantity: e.target.value })} /></label>
            <label>Đơn giá (VND)<input type="number" required min="0" step="0.01" readOnly={line.itemType === 'PART'} value={line.unitPrice} onChange={e => setLine(i, { ...line, unitPrice: e.target.value })} />{line.itemType === 'PART' && <small>Giá chuẩn của kho, không sửa tại đây.</small>}</label>
          </div>
          <button type="button" className="ws-button ws-button--secondary" disabled={draft.items.length === 1} onClick={() => setDraft(v => ({ ...v, items: v.items.filter((_, j) => j !== i) }))}>Bỏ hạng mục</button>
        </fieldset>)}
        <button type="button" className="ws-button ws-button--secondary" onClick={() => setDraft(v => ({ ...v, items: [...v.items, blankLine()] }))}>Thêm hạng mục</button>
      </fieldset>
      <p className="sd-muted">Tổng tiền chính thức được tính sau khi lưu nháp. {draftStatus.saved === false ? 'Chưa lưu được nháp trong tab.' : 'Nội dung đang nhập được giữ trong tab cho tài khoản này.'}</p>
      <div className="sm-request-actions">
        <button className="ws-button" disabled={busy || uncertain}>{busy ? 'Đang lưu…' : 'Lưu & xem lại báo giá'}</button>
        <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={() => setDraft(v => ({ ...v, createOpen: false, selected: '' }))}>Quay lại</button>
      </div>
    </form>}
    {preview && <>
      <h3>{review ? 'Xem lại trước khi gửi khách' : 'Báo giá nháp đã lưu'}</h3>
      <EstimateReview requestNo={request.requestNo} equipmentSummary={equipmentSummary} estimate={live} previous={rows.find(e => e.revisionNo === live.revisionNo - 1)} />
      <div className="sm-request-actions">
        {allows('send-estimate') && <button className="ws-button" disabled={busy || uncertain} onClick={() => { setRemove(false); confirmation.current?.showModal(); }}>Gửi báo giá</button>}
        {allows('edit-estimate') && <button className="ws-button ws-button--secondary" disabled={busy || uncertain} onClick={() => void openEditor(live)}>Quay lại chỉnh sửa</button>}
        {allows('delete-estimate') && <details><summary>Thao tác bản nháp</summary><button className="sd-danger" disabled={busy || uncertain} onClick={() => { setRemove(true); confirmation.current?.showModal(); }}>Xóa bản nháp</button></details>}
      </div>
    </>}
    {live && ['SENT', 'APPROVED'].includes(live.status) && <>
      <p><strong>{live.status === 'SENT' ? 'Đã gửi khách hàng' : 'Khách hàng đã chấp thuận'} · Phiên bản {live.revisionNo}</strong></p>
      <p className="sd-estimate-total">{formatServiceMoney(live.totalAmount, live.currency)}</p>
      <p>Hiệu lực đến: {formatDate(live.validUntil) === 'Chưa xác nhận' ? 'Không giới hạn' : formatDate(live.validUntil)}</p>
      {live.status === 'SENT' && <p>Chờ quản trị viên khách hàng duyệt hoặc từ chối trên portal. Làm mới hồ sơ để cập nhật phản hồi.</p>}
      <details><summary>Xem nội dung đã gửi</summary><EstimateReview requestNo={request.requestNo} equipmentSummary={equipmentSummary} estimate={live} /></details>
      {allows('revise-estimate') && <details><summary>Thao tác báo giá</summary><button className="ws-button ws-button--secondary" disabled={busy || uncertain} onClick={() => void act(`/service-requests/estimates/${live.id}/revise`, 'POST')}>Tạo phiên bản sửa đổi</button><p>Bản đã gửi được giữ trong lịch sử; khách sẽ duyệt lại phiên bản mới.</p></details>}
    </>}
    {rows.filter(r => r.id !== live?.id).length > 0 && <details><summary>Lịch sử báo giá ({rows.filter(r => r.id !== live?.id).length})</summary>{rows.filter(r => r.id !== live?.id).map(r => <details key={r.id}><summary>Phiên bản {r.revisionNo} · {serviceLabels[r.status] ?? r.status} · {formatServiceMoney(r.totalAmount, r.currency)}</summary><EstimateReview requestNo={request.requestNo} equipmentSummary={equipmentSummary} estimate={r} /></details>)}</details>}
    {(notice || error || mutation.error) && <p role={error || mutation.error ? 'alert' : 'status'}>{error || mutation.error || notice}</p>}
    {uncertain && <div role="status"><p>Cần kiểm tra phiên bản đã lưu trước khi gửi thêm.</p><button className="ws-button ws-button--secondary" disabled={busy} onClick={() => void reconcile()}>Kiểm tra phiên bản đã lưu</button></div>}
    <dialog ref={confirmation} aria-labelledby="sm-estimate-confirm-title" onCancel={e => { if (busy) e.preventDefault(); }}>
      <form onSubmit={e => { e.preventDefault(); if (live) void act(`/service-requests/estimates/${live.id}${remove ? '' : '/send'}`, remove ? 'DELETE' : 'POST'); }}>
        <h2 id="sm-estimate-confirm-title">{remove ? 'Xóa báo giá nháp?' : 'Gửi báo giá cho khách hàng?'}</h2>
        {live && <EstimateReview requestNo={request.requestNo} equipmentSummary={equipmentSummary} estimate={live} />}
        {(error || mutation.error) && <p role="alert">{error || mutation.error}</p>}
        <div className="sm-request-actions"><button className="ws-button ws-button--secondary" type="button" disabled={busy} onClick={() => confirmation.current?.close()}>Quay lại</button><button className={remove ? 'sd-danger' : 'ws-button'} disabled={busy || uncertain}>{remove ? 'Xác nhận xóa' : 'Xác nhận gửi báo giá'}</button></div>
      </form>
    </dialog>
  </div>;
}
