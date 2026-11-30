import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { Page } from "../../types/domain";
import { Badge, DataState, EmptyState, Pagination } from "./WorkspaceUI";
import { useWorkspaceData, value, type Row } from "./workspace-data";
import { ServiceCard } from "./ServiceDetailUI";

export default function CustomerServicePanel({
  customerId,
}: {
  customerId: string;
}) {
  const [requestPage, setRequestPage] = useState(1),
    [orderPage, setOrderPage] = useState(1),
    [revision, setRevision] = useState(0);
  const requests = useWorkspaceData<Page<Row>>(
    "requestsLive",
    `/service-requests?customerId=${customerId}&page=${requestPage}&pageSize=20`,
    revision,
  );
  const orders = useWorkspaceData<Page<Row>>('workorders', `/work-orders?customerId=${customerId}&page=${orderPage}&pageSize=20`, revision);
  const retry = () => setRevision((v) => v + 1);
  return (
    <div className="sd-stack">
      <ServiceCard
        title="Yêu cầu dịch vụ"
        actions={<CustomerListLink to={`/app/service-requests?customerId=${customerId}`} label="yêu cầu dịch vụ" />}
      >
        <DataState
          loading={requests.loading}
          error={requests.error}
          retry={retry}
        >
          {requests.data?.items.length ? (
            <>
              <ul className="m2-linked-list">
                {requests.data.items.map((row) => (
                  <li key={String(row.id)}>
                    <div>
                      <Link to={`/app/service-requests/${row.id}`}>
                        {value(row.requestNo)} · {value(row.title)}
                      </Link>
                    </div>
                    <Badge status={row.status} />
                  </li>
                ))}
              </ul>
              <Pagination
                page={requestPage}
                total={requests.data.total}
                onChange={setRequestPage}
              />
            </>
          ) : (
            <EmptyState
              title="Chưa có yêu cầu dịch vụ"
              description="Các yêu cầu sẽ xuất hiện khi khách hàng hoặc nhân viên gửi hỗ trợ."
            />
          )}
        </DataState>
      </ServiceCard>
      <ServiceCard
        title="Lệnh công việc"
        actions={<CustomerListLink to={`/app/work-orders?view=list&customerId=${customerId}`} label="lệnh công việc" />}
      >
        <DataState {...orders} retry={retry}>
          {orders.data?.items.length ? (
            <>
              <ul className="m2-linked-list">
                {orders.data.items.map(row => (
                  <li key={String(row.id)}>
                    <Link to={`/app/work-orders/${row.id}`}>{value(row.workOrderNo)} · {value(row.title)}</Link>
                    <Badge status={row.status} />
                  </li>
                ))}
              </ul>
              <Pagination page={orderPage} total={orders.data.total} onChange={setOrderPage} />
            </>
          ) : <EmptyState title="Chưa có lệnh công việc" description="Lệnh sẽ xuất hiện khi có công việc được ghi nhận cho khách hàng." />}
        </DataState>
      </ServiceCard>
    </div>
  );
}

function CustomerListLink({ to, label }: { to: string; label: string }) {
  return <Link to={to} className="ws-text-link" aria-label={`Xem tất cả ${label}`}>Xem tất cả <ArrowRight size={14} aria-hidden="true" /></Link>;
}

export function RequestLinkedOrders({ requestId }: { requestId: string }) {
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const data = useWorkspaceData<Page<Row>>(
    "workorders",
    `/work-orders?serviceRequestId=${requestId}&page=${page}&pageSize=20`,
    revision,
  );
  return (
    <ServiceCard title="Lệnh xử lý liên quan">
      <DataState
        loading={data.loading}
        error={data.error}
        retry={() => setRevision((v) => v + 1)}
      >
        {data.data?.items.length ? (
          <>
            <ul className="m2-linked-list">
              {data.data.items.map((row) => (
                <li key={String(row.id)}>
                  <Link to={`/app/work-orders/${row.id}`}>
                    {value(row.workOrderNo)}
                  </Link>
                  {row.type === "INSPECTION" && <span>Khảo sát</span>}
                  <Badge status={row.status} />
                </li>
              ))}
            </ul>
            <Pagination
              page={page}
              total={data.data.total}
              onChange={setPage}
            />
          </>
        ) : (
          <p>Chưa có lệnh công việc được tạo từ yêu cầu này.</p>
        )}
      </DataState>
    </ServiceCard>
  );
}
