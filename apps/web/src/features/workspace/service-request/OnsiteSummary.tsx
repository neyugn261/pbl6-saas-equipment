import { useState } from 'react';
import { api } from '../../../api/client';
import { DataState } from '../WorkspaceUI';
import { ServiceCard } from '../ServiceDetailUI';
import { useWorkspaceData } from '../workspace-data';
import './onsite.css';

export type VisitSummary = {
  id: string;
  number: string;
  version: number;
  status: string;
  step: string;
  requestNo?: string;
  diagnosis?: string;
  plan?: string;
  revision?: number;
  total?: number;
  labor?: number;
  signedAt?: string;
  lines?: { name: string; quantity: number; unitPrice: number }[];
  history: { action: string; at: string }[];
  previous?: { revision: number; total: number; signedAt?: string }[];
};
const steps: Record<string, string> = {
  DIAGNOSIS: 'Chờ kỹ thuật viên kiểm tra',
  REVIEW: 'Cần quản lý xem xét',
  QUOTE: 'Chờ ký báo giá tại chỗ',
  SUBMITTING: 'Đang xác nhận phiếu với kho',
  WAITING: 'Chờ kho cấp linh kiện',
  REORDER: 'Cần cấp bổ sung linh kiện',
  READY: 'Sẵn sàng sửa chữa',
  REPAIR: 'Đang sửa chữa',
  REJECTED: 'Khách đã từ chối báo giá',
};
const actions: Record<string, string> = {
  diagnose: 'Ghi nhận chẩn đoán',
  sign: 'Khách ký báo giá',
  reject: 'Khách từ chối',
  revise: 'Lập lại phương án',
  review: 'Quản lý phản hồi',
  'start-repair': 'Bắt đầu sửa chữa',
  sync: 'Kiểm tra cấp phát',
  reorder: 'Yêu cầu cấp bổ sung',
};
const money = (n: number) => n.toLocaleString('vi-VN') + ' ₫';
const time = (s: string) =>
  new Date(s).toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    dateStyle: 'short',
    timeStyle: 'short',
  });

export function VisitDetails({
  visit: v,
  manager = false,
  reload,
}: {
  visit: VisitSummary;
  manager?: boolean;
  reload: () => void;
}) {
  const [reason, setReason] = useState(''),
    [saving, setSaving] = useState(false),
    [error, setError] = useState('');
  async function review() {
    if (!reason.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      await api.workorders('/work-orders/' + v.id + '/onsite', {
        method: 'POST',
        body: { version: v.version, action: 'review', reason: reason.trim() },
      });
      reload();
    } catch {
      setError('Chưa gửi được hướng xử lý. Kiểm tra tiến độ và thử lại.');
    } finally {
      setSaving(false);
    }
  }
  const state =
    v.status === 'COMPLETED'
      ? 'Đã kết thúc công việc'
      : v.status === 'CANCELLED'
        ? 'Đã hủy lệnh'
        : v.status === 'ON_HOLD'
          ? 'Tạm dừng'
          : steps[v.step];
  return (
    <ServiceCard
      title="Dịch vụ tại hiện trường"
      description={v.number + ' · ' + state}
    >
      <div className="visit-review">
        {v.requestNo && manager && <p>Phiếu kho · {v.requestNo}</p>}
        {v.diagnosis && (
          <p>
            <strong>Chẩn đoán</strong> · {v.diagnosis}
          </p>
        )}
        {v.plan && (
          <p>
            <strong>Phương án</strong> · {v.plan}
          </p>
        )}
        {v.total !== undefined && v.step !== 'REVIEW' && (
          <>
            <strong>
              {v.labor ? 'Báo giá' : 'Bảo hành miễn phí'} · Phiên bản{' '}
              {v.revision}
            </strong>
            {v.lines?.map((line, i) => (
              <div className="visit-amount" key={i}>
                <span>
                  {line.name} × {line.quantity}
                </span>
                <span>{money(line.unitPrice * line.quantity)}</span>
              </div>
            ))}
            <div className="visit-amount">
              <span>Tiền công</span>
              <span>{money(v.labor ?? 0)}</span>
            </div>
            <div className="visit-amount visit-total">
              <strong>Tổng chi phí</strong>
              <strong>{money(v.total)}</strong>
            </div>
            {v.signedAt && <p>Đã ký tại hiện trường · {time(v.signedAt)}</p>}
          </>
        )}
        {manager && v.step === 'REVIEW' && v.status === 'IN_PROGRESS' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void review();
            }}
          >
            <label>
              Hướng xử lý cho kỹ thuật viên
              <textarea
                required
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button
              className="ws-button ws-button--primary"
              disabled={saving || !reason.trim()}
            >
              {saving ? 'Đang gửi…' : 'Gửi hướng xử lý'}
            </button>
          </form>
        )}
        {v.history.length > 0 && (
          <details>
            <summary>Lịch sử xử lý tại chỗ</summary>
            {v.previous?.map((q) => (
              <p key={q.revision}>
                Phiên bản {q.revision} · {money(q.total)}{' '}
                {q.signedAt && ' · Đã ký'}
              </p>
            ))}
            <ol>
              {v.history.map((e, i) => (
                <li key={i}>
                  {time(e.at)} · {actions[e.action] ?? 'Cập nhật hồ sơ'}
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>
    </ServiceCard>
  );
}

export default function OnsiteSummary({
  requestId,
  manager = false,
  embedded = false,
}: {
  embedded?: boolean;
  requestId: string;
  manager?: boolean;
}) {
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision((v) => v + 1);
  const view = useWorkspaceData<{ items: VisitSummary[] }>(
    'workorders',
    '/onsite-requests/' + requestId,
    revision,
  );
  return (
    <DataState {...view} retry={reload}>
      {!embedded && view.data?.items.length === 0 && <p>Chưa có lệnh tại hiện trường.</p>}
      {view.data?.items.map((v) => (
        <VisitDetails key={v.id} visit={v} manager={manager} reload={reload} />
      ))}
      {!embedded && view.data && (
        <button type="button" className="ws-text-link" onClick={reload}>
          Cập nhật tiến độ
        </button>
      )}
    </DataState>
  );
}
