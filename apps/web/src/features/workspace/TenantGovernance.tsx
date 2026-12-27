import { Link } from "react-router-dom";
import { useDirectory } from "../../routes/registration-data";
import { roleNames } from "./role-workspace";
export type StaffMember = {
  id: string;
  fullName: string;
  email: string;
  roles: string[];
  status: string;
  userType: string;
  assignments: { branchId: string; isPrimary: boolean }[];
};
type Impact = {
  orders: number;
  requests: number;
  stock: number;
  pending: number;
  plans: number;
  equipment: number;
  parts: number;
  low: number;
  sites: number;
  staff: number;
  equipmentRows: { id: string; assetCode: string }[];
};
export function StaffDuties({ id }: { id: string }) {
  const state = useDirectory<{
    jobs: { id: string; title: string; scheduledStart: string | null }[];
    appointments: number;
    parts: { id: string; name: string; qty: number }[];
  }>("organization", "/branches/review/staff/" + id);
  const x = state.value;
  if (!x)
    return (
      <p role="status">
        {state.error
          ? "Chưa kiểm tra được trách nhiệm. Hãy rà soát lại sau."
          : "Đang kiểm tra công việc và vật tư…"}
      </p>
    );
  return x.jobs.length || x.parts.length ? (
    <details className="ta-fold ta-warn" open>
      <summary>
        {x.jobs.length} lệnh mở · {x.appointments} lịch sắp tới ·{" "}
        {x.parts.length} dòng vật tư chưa đối soát
      </summary>
      {x.jobs.map((j) => (
        <Link key={j.id} to={"/app/work-orders/" + j.id}>
          {j.title}{" "}
          {j.scheduledStart &&
            " · " + new Date(j.scheduledStart).toLocaleString("vi-VN")}
        </Link>
      ))}
      {x.parts.map((r, i) => (
        <Link key={i} to={"/app/work-orders/" + r.id}>
          {r.name} × {r.qty}
        </Link>
      ))}
    </details>
  ) : (
    <small>Không có lệnh đang phụ trách hoặc vật tư chờ đối soát.</small>
  );
}
export function WarehouseCells({ branchId }: { branchId: string }) {
  const { value: x, error } = useDirectory<Impact>(
    "organization",
    "/branches/" + branchId + "/impact",
  );
  return x ? (
    <>
      <td>{x.parts}</td>
      <td>{x.low}</td>
      <td>{x.pending}</td>
    </>
  ) : (
    <td colSpan={3}>{error || "Đang tải…"}</td>
  );
}
export function BranchReview({ id, active }: { id: string; active: boolean }) {
  const { value: staff, error } = useDirectory<StaffMember[]>(
    "organization",
    "/branches/review/staff",
  );
  const team = staff?.filter(
    (m) =>
      m.status === "ACTIVE" &&
      m.assignments.some((a) => a.branchId === id && a.isPrimary),
  );
  const roles = ["SERVICE_MANAGER", "TECHNICIAN", "INVENTORY_STAFF"] as const;
  return (
    <section className="ta-review">
      <div className="ta-grid">
        {roles.map((role) => {
          const people = team?.filter((m) => m.roles.includes(role));
          return (
            <div
              key={role}
              className={active && people && !people.length ? "ta-warn" : ""}
            >
              <small>{roleNames[role]} · chi nhánh chính</small>
              <strong>
                {people
                  ? people.map((m) => m.fullName).join(", ") ||
                    "Chưa có nhân sự hoạt động"
                  : error || "Đang tải…"}
              </strong>
            </div>
          );
        })}
      </div>
    </section>
  );
}
