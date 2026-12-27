import { useMemo, useState } from 'react';
import type { RequestComment } from '../../../types/domain';
import { formatDate } from '../workspace-data';

export type CommentFilter = 'ALL' | 'CUSTOMER' | 'INTERNAL';

export function RequestCommentList({ comments, viewerId, ownUserId, filter: controlledFilter, onFilterChange, emptyLabel = 'Chưa có trao đổi.' }: {
  comments: RequestComment[];
  viewerId?: string;
  ownUserId?: string;
  filter?: CommentFilter;
  onFilterChange?: (filter: CommentFilter) => void;
  emptyLabel?: string;
}) {
  const [localFilter, setLocalFilter] = useState<CommentFilter>('ALL');
  const filter = controlledFilter ?? localFilter;
  const setFilter = (next: CommentFilter) => {
    setLocalFilter(next);
    onFilterChange?.(next);
  };
  const visible = useMemo(() => comments.filter(comment =>
    viewerId ? comment.visibility === 'CUSTOMER' : filter === 'ALL' || comment.visibility === filter,
  ), [comments, filter, viewerId]);
  return <div className="request-conversation-list">
    {!viewerId && <label className="request-comment-filter">
      <span>Lọc trao đổi</span>
      <select aria-label="Lọc trao đổi" value={filter} onChange={event => setFilter(event.target.value as CommentFilter)}>
        <option value="ALL">Tất cả trao đổi</option>
        <option value="CUSTOMER">Trao đổi với khách hàng</option>
        <option value="INTERNAL">Ghi chú nội bộ</option>
      </select>
    </label>}
    {!visible.length ? <p className="request-conversation-empty">{filter === 'INTERNAL' ? 'Chưa có ghi chú nội bộ.' : filter === 'CUSTOMER' ? 'Chưa có trao đổi với khách hàng.' : emptyLabel}</p> : <ul className="request-comment-list">
      {visible.map(comment => <li className="request-comment" data-visibility={comment.visibility} data-own={(viewerId ?? ownUserId) ? comment.authorUserId === (viewerId ?? ownUserId) : undefined} key={comment.id}>
        <div className="request-comment-meta">
          <span className={`request-comment-scope${comment.visibility === 'INTERNAL' ? ' request-comment-scope--internal' : ''}`}>
            {viewerId ? (comment.authorUserId === viewerId ? 'Bạn' : 'Phản hồi') : comment.visibility === 'INTERNAL' ? 'Ghi chú nội bộ' : 'Khách hàng có thể xem'}
          </span>
          <time dateTime={comment.createdAt}>{formatDate(comment.createdAt, true)}</time>
        </div>
        <p className="request-comment-content">{comment.content}</p>
      </li>)}
    </ul>}
  </div>;
}
