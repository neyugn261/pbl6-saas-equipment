import ServiceQualityPanel from "../ServiceQualityPanel";
import { InfoQuestions, RequestDescription, RequestInformation } from './RequestInformation';
import OnsiteSummary from './OnsiteSummary';
import { useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../../../api/client';
import { getSessionGeneration, useSession } from '../../../auth/session';
import { ArrowLeft, Check, CircleStop } from 'lucide-react';
import { PriorityBadge, StatusBadge } from '../../../components/Badges';
import { AttachmentsPanel } from '../../attachments/AttachmentsPanel';
import type { RequestStatusChange } from '../../../types/domain';
import { DataState, RelatedName } from '../WorkspaceUI';
import { RefreshButton, ServiceCard, ServiceFacts } from '../ServiceDetailUI';
import { formatServiceMoney, serviceLabels } from '../service-detail-data';
import { formatDate } from '../workspace-data';
import { draftKey, loadDraft } from '../ui-draft';
import ManagerAssessmentStep from './ManagerAssessmentStep';
import { AppliedRequestTerms } from './AppliedRequestTerms';
import ManagerDispatchStep from './ManagerDispatchStep';
import ManagerEstimateStep from './ManagerEstimateStep';
import ManagerOrderSummary from './ManagerOrderSummary';
import { ManagerRequestComments, ManagerRequestHistory } from './ManagerRequestActivity';
import { requestStages, resolveRequestStep, showDispatchForm, warrantyLabel } from './request-workspace-state';
import { useServiceRequestWorkspace } from './use-service-request-workspace';
import { mutationError, useWorkspaceMutation } from './workspace-mutation';
import './service-request-workspace.css';

export default function ServiceManagerRequestPage() {
  const { id = '' } = useParams();
  const { profile } = useSession();
  const generation = getSessionGeneration();
  // Remount all local state when either the request or the signed-in account changes.
  return <ManagerRequestWorkspace key={`${generation}:${profile?.id}:${id}`} id={id} />;
}

export function ManagerRequestWorkspace({ id }: { id: string }) {
  const entry = useLocation();
  const { profile } = useSession();
  const generation = getSessionGeneration();
  const data = useServiceRequestWorkspace(id);
  const { current: request } = data;
  const mutation = useWorkspaceMutation(`request:${id}`);
  const [selection, setSelection] = useState({ key: '', value: '' });
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const [action, setAction] = useState('');
  const [childBusy, setChildBusy] = useState(false);
  async function refresh() {
    try { setError(''); return await data.refresh(); }
    catch (cause) { if (generation === getSessionGeneration()) setError(mutationError(cause)); }
  }
  const returnPath = typeof entry.state?.returnTo === 'string' ? entry.state.returnTo : '';
  const back = ['/app/service-requests', '/app/work-orders', '/app/dashboard'].includes(returnPath.split('?')[0]) ? returnPath : '/app/service-requests';
  const pendingFor = (name: string) => loadDraft(draftKey(profile, `manager-write:${name}:${id}`), { submissionPending: false }).submissionPending;
  const [restoredDispatch] = useState(() => pendingFor('dispatch'));
  const [restoredEstimate] = useState(() => pendingFor('estimate') || loadDraft(draftKey(profile, `estimate:${id}`), { submissionPending: false }).submissionPending);
  const dispatchPending = request?.status !== 'AWAITING_INFO' && restoredDispatch && pendingFor('dispatch');
  const estimatePending = request?.status !== 'AWAITING_INFO' && restoredEstimate && (pendingFor('estimate') || loadDraft(draftKey(profile, `estimate:${id}`), { submissionPending: false }).submissionPending);
  const step = request ? resolveRequestStep({ request, orders: data.orders.data?.items ?? [], ordersError: data.orders.error, ordersLoading: data.orders.loading, pending: mutation.pending }) : null;
  const order = data.orders.data?.items[0];
  const viewKey = `${request?.status}:${request?.assessmentVersion}:${order?.id ?? ''}`;
  const view = selection.key === viewKey ? selection.value : '';
  const setView = (value: string) => setSelection({ key: viewKey, value });
  const previous = data.previous.data?.items ?? [];
  const relatedOrders = [...(data.orders.data?.items ?? []), ...previous];
  const showResults = step?.kind === 'result' || step?.kind === 'finished';
  const hasOrders = Boolean(relatedOrders.length || request?.activeWorkOrderId);
  const hasVisit = request?.onsite && (hasOrders || ['PROCESSING','RESOLVED','CLOSED'].includes(request.status));
  const sections = [
    ['overview', 'Tổng quan'],
    ...(hasOrders ? [['report', 'Báo cáo kỹ thuật']] : []),
    ...(hasVisit ? [['onsite', 'Tại hiện trường']] : []),
    ['warranty', 'Bảo hành'],
    ...(hasOrders ? [['parts', 'Phụ tùng'], ['execution', 'Nhật ký']] : []),
    ['history', 'Lịch sử'],
    ['comments', 'Trao đổi'],
  ];
  const hashKey = new URLSearchParams(entry.hash.slice(1)).get('section');
  const selected = hashKey === 'files' ? 'report' : hashKey;
  const section = showResults ? sections.find(([key]) => key === selected)?.[0] ?? 'overview' : undefined;
  const visible = (key:string) => !section || section === key;
  const orderSection = !section || ['overview','report','parts','execution','history'].includes(section);

  const ordersError = data.orders.error || data.previous.error;
  const latestPrevious = previous[0];
  const inspection = latestPrevious?.type === 'INSPECTION' && latestPrevious.status === 'COMPLETED' ? latestPrevious : null;
  const terminal = request && ['CLOSED', 'REJECTED', 'CANCELLED'].includes(request.status);
  const available = (a: string) => Boolean(request?.allowedActions.includes(a));
  const extrasDisabled = childBusy || mutation.busy || mutation.pending || dispatchPending || estimatePending || Boolean(data.orders.error) || data.orders.loading || data.orders.refreshing;
  async function run(next: string, body?: object) {
    if (!request || extrasDisabled) return;
    if (next !== 'warranty-assessment' && next !== 'comments' && !available(next)) return;
    const result = await mutation.execute('requestsLive', `/service-requests/${id}/${next}`, 'POST', body, `${request.status}:${request.assessmentVersion ?? 0}:${request.warrantyCheck?.checkedAt ?? ''}:${request.infoRequest?.revision ?? ''}`, data.refresh);
    if (result && generation === getSessionGeneration()) { setView(''); setReason(''); dialog.current?.close(); }
    return result;
  }
  async function reconcile() {
    await mutation.reconcile(async pending => {
      const fresh = await data.refresh();
      if (!fresh) return false;
      if (`${fresh.status}:${fresh.assessmentVersion ?? 0}:${fresh.warrantyCheck?.checkedAt ?? ''}:${fresh.infoRequest?.revision ?? ''}` !== pending.before) return true;
      if (pending.path.endsWith('/warranty-check')) {
        const changes = await api.requestsLive<RequestStatusChange[]>(`/service-requests/${id}/history`);
        return changes.some(h => h.reason?.includes('bảo hành') && h.changedAt === fresh.warrantyCheck?.checkedAt);
      }
      return false;
    });
  }
  const title = dispatchPending ? 'Kiểm tra kết quả điều phối' : estimatePending ? 'Kiểm tra phiên bản báo giá' : view === 'inspection' ? 'Tổ chức khảo sát tại máy' : view === 'info' ? 'Yêu cầu khách hàng bổ sung' : view === 'assessment' ? 'Thẩm định lại sự cố' : step?.title;
  const equipment = data.equipment.data;
  const warranty = request?.warrantyCheck?.result ?? data.warranty.data?.result;
  const explicitNone = equipment?.sellerImport?.warrantyStatus === 'NO';
  const address = data.site.data?.address ?? equipment?.siteDisplay?.address;
  const inlineOrder = (step?.kind === 'working' || step?.kind === 'assign') && !dispatchPending && !estimatePending && !view;
  const showDispatch = !inlineOrder && showDispatchForm(step?.kind, view, dispatchPending);
  const showEstimate = !showDispatch && (estimatePending || !view && step?.kind === 'estimate');
  const beforeOrder = !order && !request?.activeWorkOrderId;
  const showInfoForm = view === 'info' && (!mutation.pending || mutation.busy);
  const canChooseAction = !terminal && !view && beforeOrder;
  const waitingInfo = step?.kind === 'waiting-info';
  const askInfo = canChooseAction && available('request-info') && (request?.infoRequest?.items.length ?? 0) < 50 && <button type="button"
    className="ws-button ws-button--secondary sm-info-trigger" disabled={extrasDisabled}
    onClick={() => setView('info')}>{request?.infoRequest ? 'Hỏi thêm' : 'Yêu cầu bổ sung'}</button>;
  const secondaryActions = request && step && canChooseAction ? <>
    {!request.onsite && request.status === 'REVIEWING' && request.branchId && <button type="button" className="ws-button ws-button--secondary" disabled={extrasDisabled} onClick={() => setView('inspection')}>Khảo sát tại máy</button>}
    {available('assess-warranty') && request.coverageAssessment && <button type="button" className="ws-button ws-button--secondary" disabled={extrasDisabled} onClick={() => setView('assessment')}>Thẩm định lại sự cố</button>}
    {available('confirm') && <button type="button" className="ws-button ws-button--secondary" disabled={extrasDisabled} onClick={() => { setAction('confirm'); setReason(''); dialog.current?.showModal(); }}>Ghi nhận xác nhận thay khách</button>}
    {available('reopen') && <button type="button" className="ws-button ws-button--secondary" disabled={extrasDisabled} onClick={() => { setAction('reopen'); setReason(''); dialog.current?.showModal(); }}>Yêu cầu xử lý tiếp</button>}
    {available('reject') && <button type="button"
      className="ws-button ws-button--secondary sm-reject" disabled={extrasDisabled}
      onClick={() => { setAction('reject'); setReason(''); dialog.current?.showModal(); }}>
      Từ chối tiếp nhận
    </button>}
  </> : null;
  const stopped = request?.status === 'CANCELLED' || request?.status === 'REJECTED';
  const stages = stopped ? ['Tiếp nhận', request?.status === 'CANCELLED' ? 'Đã hủy' : 'Đã từ chối']
    : request?.onsite ? ['Tiếp nhận', 'Thời hạn', 'Phân công', 'Thực hiện', 'Kết quả'] : requestStages;
  const current = stopped ? 1 : step?.stage;
  return <div className="sd-page sm-request-workspace sq-request">
    <header className="customer-request">
      <div className="customer-request-top">
        <div>
          <div className="cr-title">
            <Link className="ws-text-link" to={back} aria-label="Quay lại danh sách dịch vụ"><ArrowLeft size={22} /></Link>
            <h1>{request?.title ?? 'Xử lý yêu cầu dịch vụ'}</h1>
            {request && <StatusBadge status={request.status} label={request.status === 'ACCEPTED' ? 'Đã tiếp nhận' : undefined} />}
          </div>
          {request && <div className="customer-request-meta">
            <strong>{request.requestNo}</strong>
            <span>{serviceLabels[request.type] ?? request.type}</span>
            <time dateTime={request.createdAt}>Gửi lúc {formatDate(request.createdAt, true)}</time>
          </div>}
        </div>
        <RefreshButton refresh={() => void refresh()} busy={mutation.busy || data.request.loading} />
      </div>
      {request && step && current !== undefined && <>
        <ol className="cr-progress" aria-label="Tiến trình xử lý yêu cầu">
          {stages.map((label, index) => {
            const done = index < current || request.status === 'CLOSED';
            const state = done ? 'done' : stopped ? 'stopped' : index === current ? 'current' : 'pending';
            return <li key={label} data-state={state} aria-current={index === current ? 'step' : undefined}>
              <span aria-hidden="true">{done ? <Check size={15} /> : stopped ? <CircleStop size={15} /> : index + 1}</span>
              {index === 1 && waitingInfo ? 'Bổ sung' : label}
            </li>;
          })}
        </ol>
        <div className="customer-request-next">
          <div><strong>{title}</strong><p>{dispatchPending || estimatePending ? 'Lần gửi trước đang được kiểm tra. Không gửi thêm trước khi biết kết quả.'
            : view === 'info' ? 'Nhập câu hỏi gửi khách hàng. Yêu cầu sẽ chờ phản hồi trước khi tiếp tục xử lý.'
            : view === 'inspection' ? 'Chọn kỹ thuật viên để khảo sát tại máy trước khi quyết định phương án.'
            : step.detail}</p></div>
        </div>
      </>}
    </header>
    <DataState loading={data.request.loading} error={data.request.error} retry={() => void refresh()}>
      {request && step && <>
        {(error || mutation.error) && <p className="sm-request-warning" role="alert">{error || mutation.error}</p>}
        {showResults && <nav className="sm-result-nav" aria-label="Các mục kết quả">
          {sections.map(([key,label]) => <Link key={key} to={{pathname:entry.pathname,search:entry.search,hash:'#section='+key}}
            state={entry.state} replace preventScrollReset aria-current={section===key?'page':undefined}>{label}</Link>)}
        </nav>}
        <div className="sm-request-columns customer-overview">
          <div className="sm-request-main">
            {visible('overview') && <>
            <RequestDescription description={request.description}
              actions={<div className="sm-description-actions"><PriorityBadge priority={request.priority} />{!request.infoRequest && askInfo}</div>} />
            {(request.infoRequest || showInfoForm) && <RequestInformation requestId={id} info={request.infoRequest}>
              {showInfoForm ? <InfoQuestions busy={mutation.busy} disabled={extrasDisabled}
                start={(request.infoRequest?.items.length ?? 0) + 1}
                send={reason => void run('request-info', { reason })} cancel={() => setView('')} />
                : !mutation.pending && (waitingInfo || askInfo) && <footer className="sm-request-actions">
                  {waitingInfo && available('confirm-info') && request.infoRequest && <button className="ws-button ws-button--primary"
                    disabled={extrasDisabled} onClick={() => void run('confirm-info', { revision: request.infoRequest?.revision })}>
                    Xác nhận đã đủ thông tin
                  </button>}
                  {askInfo}
                  {waitingInfo && secondaryActions}
                </footer>}
            </RequestInformation>}
            </>}
            {visible('warranty') && <section className="sm-request-warranty" aria-label="Bảo hành của thiết bị">
              <ServiceCard title="Bảo hành của thiết bị" actions={warranty &&
                <StatusBadge status={warranty} label={warrantyLabel(warranty, explicitNone)} />}>
                {request.warrantyCheck ? <div className="sm-warranty-summary">
                  <span>Ngày hết hạn <strong>{formatDate(request.warrantyCheck.warrantyEndDate)}</strong></span>
                  <span>Kiểm tra khi tiếp nhận <strong>{formatDate(request.warrantyCheck.checkedAt, true)}</strong></span>
                </div> : <DataState {...data.warranty} retry={() => void refresh()}>
                  <div className="sm-warranty-summary">
                    <span>Ngày hết hạn <strong>{formatDate(data.warranty.data?.endDate)}</strong></span>
                    <span>Ngày tra cứu <strong>{formatDate(data.warranty.data?.date)}</strong></span>
                  </div>
                </DataState>}
                {warranty === 'NO_WARRANTY' && <p>{explicitNone ? 'Nguồn bàn giao đã ghi nhận không kèm bảo hành.' : 'Chưa có bản ghi bảo hành. Đối chiếu hồ sơ bàn giao trước khi chọn phương án; thiếu dữ liệu chưa phải kết luận thu phí.'}</p>}
                {warranty === 'IN_WARRANTY' && !request.coverageAssessment && <p>Cần xác minh nguyên nhân sự cố để kết luận phạm vi bảo hành.</p>}
                {request.warrantyCheck && data.warranty.error && <p role="alert">Chưa tra cứu được bảo hành hiện tại. Kết quả tiếp nhận được giữ nguyên.</p>}
                {request.warrantyCheck && data.warranty.data && (data.warranty.data.result !== warranty || data.warranty.data.endDate !== request.warrantyCheck.warrantyEndDate) && <p className="sm-request-warning">Hồ sơ bảo hành hiện tại đã thay đổi: {warrantyLabel(data.warranty.data.result, explicitNone)}. Kết quả tiếp nhận chưa bị ghi đè.</p>}
                <section className="sm-policy">
                  <h3>{request.warrantyCheck ? 'Điều khoản đã áp dụng' : 'Điều khoản bảo hành'}</h3>
                  {request.warrantyCheck || (!data.warranty.loading && !data.warranty.error) ?
                    <AppliedRequestTerms recorded={Boolean(request.warrantyCheck)} policy={request.warrantyCheck ? request.appliedWarrantyPolicy : data.warranty.data?.policySnapshot} />
                    : null}
                </section>
                {beforeOrder && !view && step.kind !== 'warranty' && available('warranty-check') && <button className="ws-button ws-button--secondary sm-recheck" disabled={extrasDisabled} onClick={() => { setAction('warranty-check'); setReason(''); dialog.current?.showModal(); }}>Kiểm tra lại bảo hành</button>}
              </ServiceCard>
            </section>}
            {visible(hasVisit ? 'onsite' : 'warranty') && request.liveEstimate?.status === 'APPROVED' && step.kind !== 'estimate' && <ServiceCard title="Chi phí khách đã chấp thuận"><p>Phiên bản {request.liveEstimate.revisionNo}</p><strong>{formatServiceMoney(request.liveEstimate.totalAmount, request.liveEstimate.currency)}</strong><details><summary>Phạm vi đã thống nhất</summary><p>{request.liveEstimate.notes}</p><ul>{request.liveEstimate.items.map((i, index) => <li key={index}>{i.description} · {i.quantity}</li>)}</ul></details></ServiceCard>}
            {visible('overview') && !inlineOrder && !showInfoForm && (!waitingInfo || mutation.pending) && <section aria-label="Công việc hiện tại" className="sm-request-current" data-compact={!view && ['review', 'warranty', 'accept'].includes(step.kind)}>
              <ServiceCard title={showDispatch ? (view === 'inspection' ? 'Điều phối khảo sát' : 'Phân công kỹ thuật viên') : 'Xử lý yêu cầu'}>
                {request.coverageAssessment && ['accept', 'dispatch', 'estimate'].includes(step.kind) && <p><strong>{request.coverageAssessment.decision === 'COVERED' ? 'Sự cố được bảo hành' : 'Sự cố không thuộc bảo hành'}</strong> · {request.coverageAssessment.reason}</p>}
                {inspection && step.stage === 1 && <div className="sm-request-warning"><strong>Đã hoàn tất khảo sát {inspection.workOrderNo}</strong><p>{request.resolutionSummary || 'Đọc báo cáo khảo sát trước khi chốt phương án.'}</p><a className="ws-text-link" href="#service-orders">Xem lệnh khảo sát</a></div>}
                {mutation.pending ? <button className="ws-button ws-button--secondary" disabled={mutation.busy} onClick={() => void reconcile()}>Kiểm tra kết quả đã ghi nhận</button> : showDispatch ? <ManagerDispatchStep activityChanged={setChildBusy} key={`${id}:${order?.id ?? (view === 'inspection' ? 'inspection' : 'new')}`} request={request} order={order} inspection={view === 'inspection' || order?.type === 'INSPECTION'} address={address} changed={data.refresh} actions={secondaryActions} /> : showEstimate ? <DataState {...data.estimates} retry={() => void refresh()}>
                  {data.estimates.data && <ManagerEstimateStep activityChanged={setChildBusy} request={request} estimates={data.estimates.data} modelId={equipment?.modelId} equipmentSummary={equipment ? `${equipment.assetCode} · ${equipment.displayName ?? equipment.model?.name ?? equipment.serialNumber}` : undefined} changed={data.refresh} />}
                </DataState> : step.kind === 'assessment' || view === 'assessment' ? <ManagerAssessmentStep request={request} busy={extrasDisabled} save={body => run('warranty-assessment', body)} /> : ['review', 'warranty', 'accept'].includes(step.kind) ? <button className="ws-button" disabled={extrasDisabled || step.kind === 'review' && (data.warranty.loading || Boolean(data.warranty.error))} onClick={() => void run(step.kind === 'review' ? 'review' : step.kind === 'accept' ? 'accept' : 'warranty-check')}>{mutation.busy ? 'Đang lưu…' : step.action}</button> : step.kind === 'result' || step.kind === 'finished' ? <>
                  <p><strong>{serviceLabels[request.resolutionResult ?? ''] ?? (step.kind === 'result' ? 'Kết quả đã công bố' : 'Hồ sơ kết thúc')}</strong></p>
                  <p className="sd-prose">{request.resolutionSummary || 'Xem lịch sử để biết lý do và kết quả xử lý.'}</p>
                  {request.resolutionResult === 'PARTIALLY_RESOLVED' && <p className="sm-request-warning">Mới xử lý một phần. Kiểm tra phần còn lại trước khi ghi nhận khách xác nhận.</p>}
                  {request.confirmation && <p>Xác nhận lúc {formatDate(request.confirmation.recordedAt, true)}</p>}
                  <AttachmentsPanel kind="SERVICE_REQUEST_RESULT" requestId={id} />
                </> : <p>{step.detail}</p>}
                {view && !dispatchPending && !estimatePending && <button className="ws-button ws-button--secondary" disabled={mutation.busy || childBusy} onClick={() => setView('')}>Quay lại phương án hiện tại</button>}
                {!showDispatch && secondaryActions && <div className="sm-request-actions sm-request-secondary">{secondaryActions}</div>}
              </ServiceCard>
            </section>}
            {visible('onsite') && hasVisit && <OnsiteSummary key={data.revision} requestId={request.id} manager embedded />}
            {ordersError && <p className="sm-request-warning" role="alert">Chưa tải đủ lệnh công việc. <button className="ws-text-link" onClick={() => void refresh()}>Thử lại</button></p>}
            {hasOrders && <div hidden={!orderSection}><ManagerOrderSummary resultSection={section}
              key={order?.id ?? 'history'} requestId={id} orders={relatedOrders} activeId={order?.id ?? request.activeWorkOrderId}
              revision={data.revision} changed={() => void refresh()} canCoordinate={inlineOrder && !extrasDisabled}
            /></div>}
            {visible('overview') && request.resolutionResult === 'UNRESOLVED' && !inspection && <ServiceCard title="Lần xử lý trước chưa giải quyết được sự cố"><p className="sd-prose">{request.resolutionSummary}</p><p>Kiểm tra báo cáo trước khi lập phương án tiếp theo.</p></ServiceCard>}
            {step.kind !== 'result' && step.kind !== 'finished' && (relatedOrders.length > 0 || request.activeWorkOrderId || request.resolvedWorkOrderNo) &&
              <AttachmentsPanel kind="SERVICE_REQUEST_RESULT" requestId={id} standalone />}
            <div hidden={!visible('comments')}>
            <ServiceCard title="Trao đổi và ghi chú">
              <ManagerRequestComments ownUserId={profile?.id} request={request} revision={data.revision} refresh={() => void refresh()} busy={extrasDisabled}
                post={(content, visibility) => run('comments', { content, visibility })} />
            </ServiceCard>
            </div>
          </div>
          <aside className="sm-request-aside">
            <ServiceCard title="Thiết bị & khách hàng"><DataState {...data.equipment} retry={() => void refresh()}>
              {equipment && <><Link className="ws-text-link" to={`/app/equipment/${equipment.id}`}>{equipment.displayName || equipment.model?.name || equipment.assetCode}</Link><ServiceFacts items={[
                { label: 'Mã thiết bị', value: equipment.assetCode }, { label: 'Serial', value: equipment.serialNumber },
                ...(equipment.displayName && equipment.displayName !== equipment.model?.name
                  ? [{ label: 'Model', value: equipment.model?.name ?? 'Chưa ghi nhận' }] : []),
                { label: 'Khách hàng', value: <RelatedName area="organization" path={`/customers/${request.customerId}`} initial={equipment.customerDisplay?.name} fallback="Chưa tải được tên khách hàng" /> },
                { label: 'Địa điểm', value: equipment.siteDisplay?.name || <RelatedName area="organization" path={`/sites/${equipment.customerSiteId}`} fallback="Chưa tải được địa điểm" /> },
                ...(address ? [{ label: 'Địa chỉ', value: address }] : []), ...(equipment.locationDisplay?.name ? [{ label: 'Vị trí', value: equipment.locationDisplay.name }] : []),
              ]} /></>}
            </DataState></ServiceCard>
            {visible('history') && <ServiceCard title="Lịch sử xử lý">
              <ManagerRequestHistory id={id} revision={data.revision} refresh={() => void refresh()} />
            </ServiceCard>}
          </aside>
        </div>
        <div hidden={!visible('overview')}><ServiceQualityPanel key={request.status} requestId={id} /></div>
        <dialog className="sm-request-dialog" ref={dialog} aria-labelledby="sm-request-action-title" onCancel={e => { if (mutation.busy) e.preventDefault(); }}>
          <form className="sm-request-form" onSubmit={e => {
            e.preventDefault();
            if (action !== 'warranty-check' && !reason.trim()) return;
            if (action === 'confirm') {
              void (async () => {
                const evidence = await run('comments', { content: `Căn cứ xác nhận thay khách: ${reason.trim()}`, visibility: 'INTERNAL' });
                if (evidence) await run('confirm');
              })();
            } else void run(action, reason.trim() ? { reason: reason.trim() } : undefined);
          }}>
            <h2 id="sm-request-action-title">{({ reject: 'Từ chối tiếp nhận', confirm: 'Ghi nhận xác nhận thay khách', reopen: 'Yêu cầu xử lý tiếp', 'warranty-check': 'Kiểm tra lại bảo hành' } as Record<string, string>)[action]}</h2>
            <p>{action === 'reject' ? 'Yêu cầu sẽ chuyển sang Đã từ chối. Lý do sẽ được gửi cho khách hàng trong phần trao đổi.'
              : action === 'confirm' ? 'Chỉ ghi nhận khi đã có xác nhận thực tế từ khách bên ngoài portal. Ghi căn cứ để lưu vào lịch sử.' : action === 'warranty-check' ? 'Tra cứu và cập nhật lại kết quả bảo hành trong hồ sơ. Kiểm tra căn cứ trước khi xác nhận.' : 'Thao tác và lý do được lưu trong lịch sử yêu cầu.'}</p>
            {action !== 'warranty-check' && <label>{action === 'confirm' ? 'Căn cứ xác nhận của khách' : 'Lý do'}<textarea required rows={3} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} /></label>}
            {mutation.error && <p role="alert">{mutation.error}</p>}
            <div className="sm-request-actions"><button type="button" className="ws-button ws-button--secondary" disabled={mutation.busy} onClick={() => dialog.current?.close()}>Quay lại</button><button className={action === 'reject' ? 'sd-danger' : 'ws-button'} disabled={extrasDisabled || (action !== 'warranty-check' && !reason.trim())}>{mutation.busy ? 'Đang lưu…' : action === 'reject' ? 'Xác nhận từ chối' : 'Xác nhận'}</button></div>
          </form>
        </dialog>
      </>}
    </DataState>
  </div>;
}
