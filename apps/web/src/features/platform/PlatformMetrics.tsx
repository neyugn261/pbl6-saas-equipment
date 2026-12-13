import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, BadgeCheck, Boxes, Building2, CalendarClock, RefreshCw } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { State } from "../../routes/administration-ui";
import { useDirectory } from "../../routes/registration-data";
import { ServiceCard } from "../workspace/ServiceDetailUI";
import type { Page } from "../../types/domain";
import type { TenantContract } from "../../routes/tenant-contract-data";
import type { Usage } from "./platform-data";
import "./platform.css";

const count = (value: number) => value.toLocaleString("vi-VN");
const share = (value: number, total: number) => total ? `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 }).format(value / total * 100)}%` : "0%";
const palette = ["#4263b5", "#17827d", "#8a5ab5", "#bd6d19", "#b64767", "#427b46"];
const quotaGroups = [
  { code: "NORMAL", name: "Trong giới hạn", color: "#17827d" },
  { code: "NEAR", name: "Sắp đạt giới hạn", color: "#bd861d" },
  { code: "AT_LIMIT", name: "Đã đạt giới hạn", color: "#c16b24" },
  { code: "OVER", name: "Vượt giới hạn", color: "#c34f59" },
  { code: "UNKNOWN", name: "Chưa đủ dữ liệu", color: "#788494" },
];

export default function PlatformMetrics() {
  const [revision, refresh] = useState(0);
  const data = useDirectory<Usage>("organization", "/platform/usage?pageSize=1", revision);
  const expiring = useDirectory<Page<TenantContract>>("organization", "/tenant-contracts?status=EXPIRING&pageSize=1", revision);
  const s = data.value?.summary;
  const plans = s?.plans.map((plan, i) => ({ ...plan, color: plan.code === "UNDETERMINED" ? "#788494" : palette[i % palette.length] })) ?? [];
  const quota = quotaGroups.map(group => ({ ...group, tenants: s?.quota?.[group.code] ?? 0 }));
  const attention = s?.quota ? quota.filter(row => ["NEAR", "AT_LIMIT", "OVER"].includes(row.code)).reduce((sum, row) => sum + row.tenants, 0) : null;
  const partialEquipment = s && s.equipmentCoverage < s.tenants;
  return <section className="platform-metrics" aria-label="Chỉ số và biểu đồ nền tảng">
    <State {...data} retry={() => refresh(value => value + 1)} />
    {s && <>
      <div className="platform-metrics-heading">
        <div><span className="platform-section-label">BỨC TRANH VẬN HÀNH</span><p>Quy mô doanh nghiệp, gói sử dụng và những giới hạn cần theo dõi.</p></div>
        <div className="platform-metrics-update"><time dateTime={data.value!.asOf}>Cập nhật {new Date(data.value!.asOf).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</time><button type="button" className="ws-button ws-button--secondary" onClick={() => refresh(value => value + 1)}><RefreshCw size={15} aria-hidden="true" /> Làm mới chỉ số</button></div>
      </div>
      <div className="platform-kpis">
        <Link to="/admin/tenants"><span className="platform-kpi-label">Tổng doanh nghiệp<Building2 size={19} aria-hidden="true" /></span><strong>{count(s.tenants)}</strong><small><span className="platform-kpi-dot" />{count(s.active)} đang hoạt động<ArrowUpRight size={15} aria-hidden="true" /></small></Link>
        <Link to="/admin/usage"><span className="platform-kpi-label">Doanh nghiệp có gói hiệu lực<BadgeCheck size={19} aria-hidden="true" /></span><strong>{count(s.mrrCoverage)}<span className="platform-kpi-denominator"> / {count(s.tenants)}</span></strong><small>{count(s.tenants - s.mrrCoverage)} chưa có kỳ thuê hiệu lực<ArrowUpRight size={15} aria-hidden="true" /></small></Link>
        <Link to="/admin/usage"><span className="platform-kpi-label">Thiết bị đang quản lý<Boxes size={19} aria-hidden="true" /></span><strong>{s.equipmentCoverage || !s.tenants ? count(s.equipment) : "—"}</strong><small>{partialEquipment ? `Số liệu một phần: ${count(s.equipmentCoverage)}/${count(s.tenants)} doanh nghiệp` : "Đã tổng hợp toàn bộ doanh nghiệp"}<ArrowUpRight size={15} aria-hidden="true" /></small></Link>
        <Link to="/admin/contracts?status=EXPIRING"><span className="platform-kpi-label">Hợp đồng cần gia hạn<CalendarClock size={19} aria-hidden="true" /></span><strong>{expiring.value ? count(expiring.value.total) : "—"}</strong><small>{expiring.error ? "Chưa tải được · bấm để kiểm tra" : expiring.loading ? "Đang tải hợp đồng…" : "Hết hạn trong 30 ngày, chưa có kỳ tiếp"}<ArrowUpRight size={15} aria-hidden="true" /></small></Link>
      </div>
      {!!data.value!.failures.length && <p className="platform-metrics-warning" role="status">Một số nguồn chưa phản hồi. Số thiết bị và mức sử dụng có thể chưa đầy đủ; chọn Làm mới chỉ số để thử lại.</p>}
      <div className="platform-charts">
        <ServiceCard title="Doanh nghiệp theo gói sử dụng" description="Số lượng và tỷ trọng theo kỳ thuê đang hiệu lực." actions={<Link className="ws-text-link" to="/admin/usage">Xem danh sách <ArrowUpRight size={14} aria-hidden="true" /></Link>}>
          {s.tenants > 0 && plans.some(plan => plan.tenants > 0) ? <>
            <div className="platform-plan-distribution">
              <div className="platform-donut" aria-hidden="true">
                <ResponsiveContainer width="100%" height={260}><PieChart><Pie data={plans.filter(plan => plan.tenants > 0)} nameKey="name" dataKey="tenants" innerRadius={78} outerRadius={108} paddingAngle={3} stroke="var(--shop-paper)" strokeWidth={3} isAnimationActive={false}>
                  {plans.filter(plan => plan.tenants > 0).map(plan => <Cell key={plan.code} fill={plan.color} />)}
                </Pie><Tooltip formatter={(value) => [`${count(Number(value))} doanh nghiệp`, "Số lượng"]} /></PieChart></ResponsiveContainer>
                <div className="platform-donut-total"><strong>{count(s.tenants)}</strong><span>doanh nghiệp</span></div>
              </div>
              <ul className="platform-chart-legend" aria-label="Chú giải số doanh nghiệp theo gói">
                {plans.map(plan => <li key={plan.code}><span className="platform-chart-swatch" style={{ backgroundColor: plan.color }} /><div><span>{plan.name}</span><small>{share(plan.tenants, s.tenants)} tổng doanh nghiệp</small></div><strong>{count(plan.tenants)}<small>doanh nghiệp</small></strong></li>)}
              </ul>
            </div>
            {plans.some(plan => plan.code === "UNDETERMINED" && plan.tenants > 0) && <p className="platform-chart-note">“Chưa xác định gói” là doanh nghiệp chưa có kỳ thuê chính đang hiệu lực.</p>}
          </> : <p className="platform-chart-empty">Chưa có doanh nghiệp để thống kê theo gói.</p>}
        </ServiceCard>
        <ServiceCard title="Mức sử dụng giới hạn gói" description="Theo dõi giới hạn thiết bị, tài khoản nội bộ và chi nhánh." actions={<Link className="ws-text-link" to="/admin/usage">Kiểm tra mức dùng <ArrowUpRight size={14} aria-hidden="true" /></Link>}>
          {s.tenants > 0 && s.quota ? <>
            <div className="platform-chart-summary"><strong>{count(attention!)}</strong><span>doanh nghiệp sắp đạt, đạt hoặc vượt giới hạn</span></div>{(s.quota.UNKNOWN ?? 0) > 0 && <Link className="platform-unknown-notice" to="/admin/usage?quota=UNKNOWN">{count(s.quota.UNKNOWN)} doanh nghiệp chưa đủ dữ liệu để đánh giá <ArrowUpRight size={13} aria-hidden="true" /></Link>}
            <div className="platform-quota-chart" aria-hidden="true">
              <ResponsiveContainer width="100%" height={230}><BarChart data={quota} layout="vertical" margin={{ top: 6, right: 40, left: 0, bottom: 0 }} barSize={17}>
                <CartesianGrid horizontal={false} stroke="#e5e9ed" strokeDasharray="3 4" />
                <XAxis type="number" allowDecimals={false} domain={[0, Math.max(1, ...quota.map(row => row.tenants))]} tickFormatter={count} axisLine={false} tickLine={false} tick={{ fill: "#647285", fontSize: 12 }} />
                <YAxis type="category" dataKey="name" width={160} tickFormatter={value => `${value} · ${count(quota.find(row => row.name === value)?.tenants ?? 0)}`} axisLine={false} tickLine={false} tick={{ fill: "#425166", fontSize: 12 }} />
                <Tooltip cursor={{ fill: "#f1f4f7" }} formatter={(value) => [`${count(Number(value))} doanh nghiệp`, "Số lượng"]} />
                <Bar dataKey="tenants" name="Số doanh nghiệp" radius={[0, 4, 4, 0]} isAnimationActive={false}>{quota.map(row => <Cell key={row.code} fill={row.color} />)}<LabelList dataKey="tenants" position="right" fill="#283b50" fontSize={13} formatter={value => count(Number(value))} /></Bar>
              </BarChart></ResponsiveContainer>
              <span className="platform-axis-caption">Đơn vị: doanh nghiệp</span>
            </div>
            <details className="platform-chart-details"><summary>Xem số liệu và mở danh sách theo mức sử dụng</summary><ul>{quota.map(row => <li key={row.code}><Link to={`/admin/usage?quota=${row.code}`}><span className="platform-chart-swatch" style={{ backgroundColor: row.color }} /><span>{row.name}</span><strong>{count(row.tenants)} · {share(row.tenants, s.tenants)}</strong><ArrowUpRight size={13} aria-hidden="true" /></Link></li>)}</ul></details>
            <p className="platform-chart-note">Mỗi doanh nghiệp thuộc một nhóm. “Chưa đủ dữ liệu” gồm thiếu kỳ thuê hoặc chưa đọc đủ nguồn. Vượt giới hạn không tự khóa dịch vụ.</p>
          </> : <p className="platform-chart-empty">{s.tenants ? "Chưa có dữ liệu mức sử dụng. Mở danh sách để kiểm tra." : "Chưa có doanh nghiệp để đánh giá mức sử dụng."}</p>}
        </ServiceCard>
      </div>
    </>}
  </section>;
}