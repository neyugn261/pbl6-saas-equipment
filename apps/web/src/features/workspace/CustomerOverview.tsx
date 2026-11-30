import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useDirectory } from "../../routes/registration-data";
import { DirectoryPicker } from "../../routes/registration-shared";
import type { EquipmentRecord, Page } from "../../types/domain";
import { ServiceCard } from "./ServiceDetailUI";
import { Badge, DataState, EmptyState } from "./WorkspaceUI";
import { formatDate } from "./workspace-data";

const openStatuses =
  "NEW,REVIEWING,AWAITING_INFO,AWAITING_CUSTOMER_APPROVAL,ACCEPTED,PROCESSING,COST_REJECTED";

export default function CustomerOverview({ customerId, revision }: {
  customerId: string;
  revision: number;
}) {
  const equipment = useDirectory<
    Page<EquipmentRecord> & { summary?: { inWarranty: number } }
  >("assetM2", `/equipment?customerId=${customerId}&pageSize=1`, revision);
  const requests = useDirectory<Page<unknown>>(
    "requestsLive",
    `/service-requests?customerId=${customerId}&pageSize=1&status=${openStatuses}`,
    revision,
  );
  const metrics = [
    { label: "Thiết bị đã ghi nhận", value: equipment.value?.total, state: equipment, url: `/app/equipment?customerId=${customerId}` },
    { label: "Thiết bị còn bảo hành", value: equipment.value?.summary?.inWarranty, state: equipment, url: `/app/equipment?customerId=${customerId}&warranty=IN_WARRANTY` },
    { label: "Yêu cầu đang mở", value: requests.value?.total, state: requests, url: `/app/service-requests?customerId=${customerId}&status=${openStatuses}` },
  ];
  return (
    <section className="equipment-summary customer-dossier__metrics" aria-label="Tổng quan khách hàng" aria-busy={equipment.loading || requests.loading}>
      {metrics.map(({ label, value, state, url }) => (
        <div className="equipment-summary__card" key={label}>
          <span>{label}</span>
          <strong>{value?.toLocaleString("vi-VN") ?? "—"}</strong>
          {value == null && !state.loading && <small>{state.error ? "Chưa tải được số liệu" : "Chưa có số liệu"}</small>}
          <Link className="ws-text-link" to={url} aria-label={`Xem danh sách · ${label}`}>Xem danh sách <ArrowRight size={14} aria-hidden="true" /></Link>
        </div>
      ))}
    </section>
  );
}

export function CustomerMaintenance({ customerId }: { customerId: string }) {
  const [equipmentId, setEquipmentId] = useState("");
  const [revision, setRevision] = useState(0);
  const plans = useDirectory<
    Page<{ id: string; name: string; status: string; nextDueDate: string }>
  >(
    "maintenance",
    equipmentId
      ? `/maintenance-plans?equipmentId=${equipmentId}&pageSize=100`
      : null,
    revision,
  );
  return (
    <ServiceCard
      title="Kế hoạch bảo trì"
      actions={equipmentId && <Link className="ws-text-link" to={`/app/maintenance?equipmentId=${equipmentId}`}>
        Xem tất cả <ArrowRight size={14} aria-hidden="true" />
      </Link>}
    >
      <div className="customer-dossier__maintenance sd-stack">
        <DirectoryPicker
          label="Thiết bị của khách hàng"
          area="assetM2"
          path={`/equipment?customerId=${customerId}`}
          selected={equipmentId}
          onChange={setEquipmentId}
        />
        {equipmentId && (
          <DataState {...plans} retry={() => setRevision(value => value + 1)}>
            {plans.value?.items.length ? (
              <ul className="m2-linked-list">
                {plans.value.items.map(plan => (
                  <li key={plan.id}>
                    <div>
                      <Link to={`/app/maintenance/${plan.id}`}>{plan.name}</Link>
                      <p>Kỳ tiếp theo · {formatDate(plan.nextDueDate)}</p>
                    </div>
                    <Badge status={plan.status} />
                  </li>
                ))}
              </ul>
            ) : <EmptyState title="Chưa có kế hoạch bảo trì" description="Thiết bị này chưa có lịch bảo trì được ghi nhận." />}
          </DataState>
        )}
      </div>
    </ServiceCard>
  );
}
