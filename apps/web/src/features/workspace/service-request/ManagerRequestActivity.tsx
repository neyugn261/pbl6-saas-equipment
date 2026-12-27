import { useState } from 'react';
import type { RequestComment, RequestStatusChange } from '../../../types/domain';
import { DataState } from '../WorkspaceUI';
import { formatDate, useWorkspaceData } from '../workspace-data';
import { StatusBadge } from '../../../components/Badges';
import type { ManagerRequest } from './workspace-types';
import { RequestCommentList, type CommentFilter } from './RequestCommentList';

export function ManagerRequestComments({ request, revision, refresh, post, busy, ownUserId }: {
  request: ManagerRequest; revision: number; refresh: () => void; busy: boolean; post: (content: string, visibility: string) => Promise<unknown>; ownUserId?: string;
}) {
  const state = useWorkspaceData<RequestComment[]>('requestsLive', `/service-requests/${request.id}/comments`, revision);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [visibility, setVisibility] = useState('CUSTOMER');
  const [filter, setFilter] = useState<CommentFilter>('ALL');
  const activeVisibility = filter === 'ALL' ? visibility : filter;
  const content = drafts[activeVisibility] ?? '';
  const setContent = (value: string) => setDrafts(previous => ({ ...previous, [activeVisibility]: value }));
  return <DataState {...state} retry={refresh}>
    <RequestCommentList comments={state.data ?? []} ownUserId={ownUserId} filter={filter} onFilterChange={next => { setFilter(next); if (next !== 'ALL') setVisibility(next); }} />
    {request.allowedActions.includes('add-comment') && <form className="m1-comment request-comment-composer sm-request-form" onSubmit={async e => { e.preventDefault(); if (await post(content.trim(), activeVisibility)) setContent(''); }}>
      <label htmlFor="service-request-comment-content">
        {activeVisibility === 'INTERNAL' ? 'Ghi chú chỉ hiển thị cho nhân viên nội bộ' : 'Tin nhắn khách hàng có thể xem'}
        <textarea id="service-request-comment-content" aria-describedby="service-request-comment-help" required rows={3} maxLength={2000} disabled={busy} value={content}
          placeholder={activeVisibility === 'INTERNAL' ? 'Nhập ghi chú nội bộ…' : 'Nhập nội dung gửi khách hàng…'}
          onChange={e => setContent(e.target.value)} />
      </label>
      <div className="request-comment-toolbar">
        {filter === 'ALL' && <label className="request-comment-visibility"><span>Hiển thị với</span><select aria-label="Phạm vi hiển thị" value={visibility} disabled={busy} onChange={e => setVisibility(e.target.value)}><option value="CUSTOMER">Khách hàng và nội bộ</option><option value="INTERNAL">Chỉ nội bộ</option></select></label>}
        <button className="ws-button ws-button--primary" disabled={busy || !content.trim()}>{activeVisibility === 'INTERNAL' ? 'Lưu ghi chú nội bộ' : 'Gửi cho khách hàng'}</button>
      </div>
      <p id="service-request-comment-help" className="request-comment-help">{activeVisibility === 'INTERNAL' ? 'Chỉ nhân viên có quyền truy cập yêu cầu thấy ghi chú này.' : 'Khách hàng và nhân viên có quyền truy cập yêu cầu sẽ thấy tin nhắn này.'}</p>
    </form>}
  </DataState>;
}

export function ManagerRequestHistory({ id, revision, refresh }: { id: string; revision: number; refresh: () => void }) {
  const state = useWorkspaceData<RequestStatusChange[]>('requestsLive', `/service-requests/${id}/history`, revision);
  return <DataState {...state} retry={refresh}>
    <ol className="sm-request-history">
      {state.data?.filter(h => h.newStatus).reverse().map(h => <li key={h.id}>
        <StatusBadge status={h.newStatus} />
        <time dateTime={h.changedAt}>{formatDate(h.changedAt, true)}</time>
        {h.reason && <p className="sd-prose">{h.reason}</p>}
      </li>)}
    </ol>
    {!state.data?.length && <p>Chưa có thay đổi trạng thái.</p>}
  </DataState>;
}
