import { useState } from 'react';
import { Link } from 'react-router-dom';
import { technicianName } from '../../../display-names';
import { Badge, DataState } from '../WorkspaceUI';
import { ServiceFacts } from '../ServiceDetailUI';
import { formatDate, useWorkspaceData, type Row } from '../workspace-data';
import { serviceLabels } from '../service-detail-data';
import type { ManagerOrder } from './workspace-types';

export default function ManagerOrderSummary({ order }: { order: ManagerOrder }) {
  const [revision, setRevision] = useState(0);
  const state = useWorkspaceData<Row[]>('workorders', `/work-orders/${order.id}/history`, revision);
  const last = state.data?.at(-1);
  const reason = String(last?.reason ?? '');
  return <div>
    <p><Link className="ws-text-link" to={`/app/work-orders/${order.id}`}>{order.workOrderNo}</Link> · <Badge status={order.status} /></p>
    <ServiceFacts items={[
      { label: 'Loại công việc', value: serviceLabels[order.type] ?? order.type },
      { label: 'Kỹ thuật viên', value: order.currentTechnicianId ? technicianName(order.currentTechnicianName, order.currentTechnicianEmployeeCode) : 'Chưa phân công' },
      { label: 'Lịch dự kiến', value: `${formatDate(order.scheduledStart, true)} — ${formatDate(order.scheduledEnd, true)}` },
    ]} />
    {['ON_HOLD', 'CREATED'].includes(order.status) && <DataState {...state} retry={() => setRevision(v => v + 1)}>
      {reason && <p className="sm-request-warning">Lý do cập nhật gần nhất: {reason}</p>}
    </DataState>}
    <Link className="ws-text-link" to={`/app/work-orders/${order.id}`}>Mở lệnh để xem chi tiết, đổi lịch hoặc xử lý trở ngại →</Link>
  </div>;
}
