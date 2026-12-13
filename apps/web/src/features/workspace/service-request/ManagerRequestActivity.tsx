import { useState } from 'react';
import type { RequestComment, RequestStatusChange } from '../../../types/domain';
import { DataState } from '../WorkspaceUI';
import { formatDate, useWorkspaceData } from '../workspace-data';
import { serviceLabels } from '../service-detail-data';
import type { ManagerRequest } from './workspace-types';

export function ManagerRequestComments({ request, revision, refresh, post, busy }: {
  request: ManagerRequest; revision: number; refresh: () => void; busy: boolean; post: (content: string, visibility: string) => Promise<unknown>;
}) {
  const state = useWorkspaceData<RequestComment[]>('requestsLive', `/service-requests/${request.id}/comments`, revision);
  const [content, setContent] = useState('');
  const [visibility, setVisibility] = useState('CUSTOMER');
  return <DataState {...state} retry={refresh}>
    <ul className="sm-request-comments">{state.data?.map(c => <li key={c.id}>
      <small>{c.visibility === 'CUSTOMER' ? 'Khách hàng thấy' : 'Nội bộ'} · {formatDate(c.createdAt, true)}</small><p className="sd-prose">{c.content}</p>
    </li>)}</ul>
    {!state.data?.length && <p>Chưa có trao đổi. Câu hỏi bổ sung và phản hồi của khách sẽ xuất hiện ở đây.</p>}
    {request.allowedActions.includes('add-comment') && <form className="sm-request-form" onSubmit={async e => { e.preventDefault(); if (await post(content.trim(), visibility)) setContent(''); }}>
      <label>Gửi đến<select value={visibility} disabled={busy} onChange={e => setVisibility(e.target.value)}><option value="CUSTOMER">Khách hàng</option><option value="INTERNAL">Nội bộ</option></select></label>
      <label>Nội dung trao đổi<textarea required rows={3} maxLength={2000} disabled={busy} value={content} onChange={e => setContent(e.target.value)} /></label>
      <button className="ws-button ws-button--secondary" disabled={busy || !content.trim()}>Gửi trao đổi</button>
    </form>}
  </DataState>;
}

export function ManagerRequestHistory({ id, revision, refresh }: { id: string; revision: number; refresh: () => void }) {
  const state = useWorkspaceData<RequestStatusChange[]>('requestsLive', `/service-requests/${id}/history`, revision);
  return <DataState {...state} retry={refresh}><ol className="sm-request-history">{state.data?.map(h => <li key={h.id}><strong>{h.newStatus === 'ACCEPTED' ? 'Đã tiếp nhận' : serviceLabels[h.newStatus] ?? h.newStatus}</strong><small>{formatDate(h.changedAt, true)}</small>{h.reason && <p>{h.reason}</p>}</li>)}</ol></DataState>;
}
