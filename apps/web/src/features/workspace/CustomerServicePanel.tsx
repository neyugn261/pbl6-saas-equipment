import { DirectoryPagination } from "../../routes/registration-shared";
import { PriorityBadge } from "../../components/Badges";
import { requestResponsibility, serviceLabels, workOrderNextStep } from "./service-detail-data";
import { ArrowRight, Eye } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { Page } from "../../types/domain";
import { Badge, DataState, EmptyState, EquipmentIdentity, Pagination } from "./WorkspaceUI";
import { asRow, formatDate, useWorkspaceData, value, type Row } from "./workspace-data";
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
  const numbers = new Map(requests.data?.items.map(row => [row.id, row.requestNo]));
  return (
    <div className="sd-stack customer-services">
      <ServiceCard
        flushBody
        title="Yêu cầu dịch vụ"
        actions={<CustomerListLink to={`/app/service-requests?customerId=${customerId}`} label="yêu cầu dịch vụ" />}
      >
        <DataState {...requests} retry={retry}>
          {requests.data?.items.length ? (
            <>
              <div className="ws-table-wrap">
                <table className="ws-table" aria-label="Yêu cầu dịch vụ">
                  <thead><tr>
                    <th scope="col">Yêu cầu dịch vụ</th>
                    <th scope="col">Thiết bị</th>
                    <th scope="col">Thời điểm gửi</th>
                    <th scope="col">Ưu tiên</th>
                    <th scope="col">Trạng thái</th>
                    <th scope="col">Thao tác</th>
                  </tr></thead>
                  <tbody>
                    {requests.data.items.map(row => {
                      const url = `/app/service-requests/${row.id}`;
                      return (
                        <tr key={String(row.id)}>
                          <td>
                            <Link className="ws-text-link" to={url}>{value(row.requestNo)}</Link>
                            <strong>{value(row.title)}</strong>
                            <small>
                              <Link className="ws-text-link" to={`/app/work-orders?view=list&customerId=${customerId}&serviceRequestId=${row.id}`}>
                                Xem lệnh liên quan
                              </Link>
                            </small>
                          </td>
                          <td><EquipmentIdentity equipmentId={row.equipmentId} /></td>
                          <td>{formatDate(row.createdAt, true)}</td>
                          <td><PriorityBadge priority={String(row.priority ?? "NORMAL")} /></td>
                          <td>
                            <Badge status={row.status} label={row.status === "ACCEPTED" ? "Đã tiếp nhận" : undefined} />
                            <small>{value(asRow(row.followUp).nextAction, requestResponsibility(row.status)[1])}</small>
                          </td>
                          <DetailAction to={url} label={`yêu cầu ${value(row.requestNo)}`} />
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <DirectoryPagination page={requestPage} total={requests.data.total} label="yêu cầu" onChange={setRequestPage} />
            </>
          ) : <EmptyState title="Chưa có yêu cầu dịch vụ" description="Các yêu cầu sẽ xuất hiện khi khách hàng hoặc nhân viên gửi hỗ trợ." />}
        </DataState>
      </ServiceCard>
      <ServiceCard
        flushBody
        title="Lệnh công việc"
        actions={<CustomerListLink to={`/app/work-orders?view=list&customerId=${customerId}`} label="lệnh công việc" />}
      >
        <DataState {...orders} retry={retry}>
          {orders.data?.items.length ? (
            <>
              <div className="ws-table-wrap">
                <table className="ws-table" aria-label="Lệnh công việc">
                  <thead><tr>
                    <th scope="col">Lệnh công việc</th>
                    <th scope="col">Thiết bị</th>
                    <th scope="col">Nguồn tạo lệnh</th>
                    <th scope="col">Lịch dự kiến</th>
                    <th scope="col">Trạng thái</th>
                    <th scope="col">Thao tác</th>
                  </tr></thead>
                  <tbody>
                    {orders.data.items.map(row => {
                      const url = `/app/work-orders/${row.id}`;
                      return (
                        <tr key={String(row.id)}>
                          <td>
                            <Link className="ws-text-link" to={url}>{value(row.workOrderNo)}</Link>
                            <strong>{value(row.title)}</strong>
                            <small>{serviceLabels[String(row.type)]}</small>
                          </td>
                          <td><EquipmentIdentity equipmentId={row.equipmentId} /></td>
                          <td>
                            {row.serviceRequestId ? (
                              <Link className="ws-text-link" to={`/app/service-requests/${row.serviceRequestId}`}>
                                {value(numbers.get(row.serviceRequestId), "Yêu cầu dịch vụ")}
                              </Link>
                            ) : row.maintenanceTaskId ? "Bảo trì định kỳ" : "—"}
                          </td>
                          <td>{row.scheduledStart ? formatDate(row.scheduledStart, true) : "Chưa có lịch"}</td>
                          <td>
                            <Badge status={row.status} />
                            <small>{workOrderNextStep(row)[0]}</small>
                          </td>
                          <DetailAction to={url} label={`lệnh ${value(row.workOrderNo)}`} />
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <DirectoryPagination page={orderPage} total={orders.data.total} label="lệnh" onChange={setOrderPage} />
            </>
          ) : <EmptyState title="Chưa có lệnh công việc" description="Lệnh sẽ xuất hiện khi có công việc được ghi nhận cho khách hàng." />}
        </DataState>
      </ServiceCard>
    </div>
  );
}

function DetailAction({ to, label }: { to: string; label: string }) {
  return (
    <td>
      <Link className="row-icon-action" to={to} title="Xem chi tiết" aria-label={`Xem chi tiết ${label}`}>
        <Eye size={17} aria-hidden="true" />
      </Link>
    </td>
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
