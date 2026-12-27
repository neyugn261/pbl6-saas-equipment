import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Building2, CalendarDays, ChartColumn, CheckCircle2, ClipboardList, Warehouse, Wrench } from "lucide-react";
import { useBranches } from "../reports/useBranches";
import { useDirectory } from "../../routes/registration-data";
import ServiceManagerDashboard from "./ServiceManagerDashboard";
import InventoryStaffDashboard from "./InventoryStaffDashboard";
import OperationsDesk from "./OperationsDesk";
import { TenantActivity, type ActivityData } from "./TenantActivity";

const views = [
  ["manager", "Quản lý dịch vụ", ClipboardList],
  ["technician", "Kỹ thuật viên", Wrench],
  ["inventory", "Nhân viên kho", Warehouse],
  ["dispatcher", "Điều phối viên", CalendarDays],
  ["activity", "Hoạt động", ChartColumn],
] as const;

function BranchActivity({ branch }: { branch: { id: string; name: string } }) {
  const [params, setParams] = useSearchParams();
  const months = ["1", "3", "6", "12"].find(m => m === params.get("months")) ?? "1";
  const [today] = useState(() => new Date(Date.now() + 7 * 3600000));
  const end = today.toISOString().slice(0, 10);
  const from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1 - Number(months), 1))
    .toISOString().slice(0, 10);
  const range = new URLSearchParams({
    from: from + "T00:00:00+07:00",
    to: new Date(Date.parse(end + "T00:00:00+07:00") + 86400000).toISOString(),
    branchId: branch.id,
  });
  const analytics = useDirectory<ActivityData>("workorders", "/reports/work-orders/summary?" + range);
  return (
    <TenantActivity branches={[branch]} branch={branch.id} data={analytics.value}
      loading={analytics.loading} error={analytics.error} from={from} to={end} months={months}
      onPeriod={value => setParams({desk: "activity", branchId: branch.id, months: value})}
      reportLink={"/app/reports?" + new URLSearchParams({from, to: end, branchId: branch.id})} />
  );
}

export default function BranchDesk({ roles }: { roles: string[] }) {
  const [params, setParams] = useSearchParams();
  const [revision, retry] = useState(0);
  const branches = useBranches(true, revision);
  if (branches.loading) return <p role="status">Đang tải cơ sở…</p>;
  if (branches.error) return <p role="alert">Không tải được cơ sở. <button onClick={() => retry(v => v + 1)}>Thử lại</button></p>;
  const available = branches.items.filter(b => !b.status || b.status === "ACTIVE");
  const branch = available.find(b => b.id === params.get("branchId"));
  const desks = views.filter(([key]) => key !== "dispatcher" || roles.includes("DISPATCHER"));
  const desk = desks.find(([key]) => key === params.get("desk"))?.[0] ?? "manager";
  const tab = params.get("tab");
  return (
    <>
      <section className="cd-sites" aria-label="Chọn cơ sở làm việc">
        <h2>Chọn cơ sở làm việc</h2>
        {!available.length && <p>Doanh nghiệp chưa có cơ sở đang hoạt động.</p>}
        {params.has("branchId") && !branch && <p role="alert">Cơ sở không khả dụng. Vui lòng chọn lại.</p>}
        <div className="cd-site-options">
          {available.map(item => (
            <button key={item.id} type="button" aria-pressed={branch?.id === item.id}
              onClick={() => setParams({ desk, branchId: item.id, ...(desk === "manager" && tab ? {tab} : {}) })}>
              <Building2 size={21} />
              <span><strong>{item.name}</strong><small>{[item.code, item.address].filter(Boolean).join(" · ")}</small></span>
              {branch?.id === item.id && <CheckCircle2 size={19} />}
            </button>
          ))}
        </div>
      </section>
      {branch && (
        <div key={branch.id}>
          <nav className="desk-roles" aria-label={"Nghiệp vụ tại " + branch.name}>
            {desks.map(([key, label, Icon]) => (
              <Link key={key} aria-current={desk === key ? "page" : undefined}
                to={"/app/dashboard?" + new URLSearchParams({desk: key, branchId: branch.id})}>
                <Icon size={17} />{label}
              </Link>
            ))}
          </nav>
          {desk === "manager" ? <ServiceManagerDashboard branchId={branch.id} />
            : desk === "inventory" ? <InventoryStaffDashboard admin branchId={branch.id} key={params.get("warehouseId")} />
            : desk === "activity" ? <BranchActivity branch={branch} />
            : <OperationsDesk key={desk} desk={desk} admin branchId={branch.id} />}
        </div>
      )}
    </>
  );
}
