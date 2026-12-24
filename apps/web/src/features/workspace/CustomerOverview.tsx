import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { useDirectory } from "../../routes/registration-data";
import type { EquipmentRecord, Page } from "../../types/domain";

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
