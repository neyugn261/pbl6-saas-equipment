import { Link } from "react-router-dom";
import {
  ServiceCard,
  ServiceFacts,
  ServiceNotice,
} from "../features/workspace/ServiceDetailUI";
import { useDirectory } from "./registration-data";
import { LoadState } from "./registration-shared";

type Terms = { status: string; snapshot?: Record<string, string> };
type Group = {
  id: string;
  batchCode: string | null;
  customerId: string;
  documentNo: string | null;
  policyCode: string | null;
  policyVersion: string | null;
  warranty: Terms;
  maintenance: Terms;
  equipment: { id: string; assetCode: string; serialNumber: string }[];
};
const labels: Record<string, string> = {
  provider: "Đơn vị cung cấp",
  durationMonths: "Thời hạn (tháng)",
  startBasis: "Mốc bắt đầu",
  effectiveDate: "Ngày hiệu lực",
  endDate: "Ngày kết thúc",
  scope: "Phạm vi",
  coveredCauses: "Nguyên nhân được bảo hành",
  exclusions: "Loại trừ",
  customerTerms: "Điều kiện",
  maintenanceCount: "Số lần / thiết bị",
  countBasis: "Cách tính số lần",
  frequencyValue: "Chu kỳ",
  frequencyUnit: "Đơn vị chu kỳ",
  firstDueDate: "Kỳ đầu",
  fixedDates: "Ngày cố định",
  appendix: "Phụ lục",
};
const values: Record<string, string> = {
  HANDOVER: "Ngày bàn giao thực tế",
  PURCHASE: "Ngày mua",
  FIXED: "Ngày hiệu lực trong hồ sơ",
  PER_EQUIPMENT: "Cho mỗi thiết bị",
  MONTH: "Tháng",
  YEAR: "Năm",
  DAY: "Ngày",
  WEEK: "Tuần",
};

export function BatchPolicyPanel({
  modelId,
  maintenance = false,
}: {
  modelId: string;
  maintenance?: boolean;
}) {
  const data = useDirectory<{ items: Group[] }>(
    "assetM2",
    `/bulk-handovers/models/${modelId}/service-policies`,
  );
  return (
    <div className="ws-stack">
      <ServiceNotice title="Điều khoản theo lô">
        Điều khoản được ghi nhận từ file theo lô/model. Nhập lô thiết bị kèm
        điều khoản để bổ sung dữ liệu.
      </ServiceNotice>
      <LoadState {...data} />
      {data.value?.items.length === 0 && (
        <p>Chưa có điều khoản được nhập cho model này.</p>
      )}
      {data.value?.items.map((group) => {
        const term = maintenance ? group.maintenance : group.warranty;
        return (
          <ServiceCard
            key={group.id}
            title={`Lô ${group.batchCode ?? "cũ — chưa có mã lô"} · ${group.equipment.length} thiết bị`}
          >
            <ServiceFacts
              items={[
                {
                  label: "Khách hàng",
                  value: (
                    <Link to={`/app/customers/${group.customerId}`}>
                      Xem khách hàng
                    </Link>
                  ),
                },
                {
                  label: "Chứng từ",
                  value: group.documentNo ?? "Chưa ghi nhận",
                },
                {
                  label: "Mã / phiên bản điều khoản",
                  value:
                    [group.policyCode, group.policyVersion]
                      .filter(Boolean)
                      .join(" / ") || "Theo hồ sơ nhập",
                },
                {
                  label: maintenance ? "Cam kết bảo trì" : "Cam kết bảo hành",
                  value:
                    term.status === "YES"
                      ? "Có"
                      : term.status === "NO"
                        ? "Không có"
                        : "Cần đối chiếu",
                },
                ...Object.entries(term.snapshot ?? {})
                  .filter(([key, value]) => labels[key] && value)
                  .map(([key, value]) => ({
                    label: labels[key],
                    value: values[value] ?? value,
                  })),
              ]}
            />
            {maintenance && group.batchCode && (
              <Link
                className="ws-text-link"
                to={`/app/maintenance?tab=planning&q=${encodeURIComponent(group.batchCode)}`}
              >
                Lập kế hoạch theo lô
              </Link>
            )}
            <details>
              <summary>Thiết bị áp dụng ({group.equipment.length})</summary>
              <ul>
                {group.equipment.map((eq) => (
                  <li key={eq.id}>
                    <Link to={`/app/equipment/${eq.id}`}>
                      {eq.assetCode} · {eq.serialNumber}
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          </ServiceCard>
        );
      })}
    </div>
  );
}
