import { SetupPage } from "../../routes/registration-shared";
import { StatusBadge } from "../../components/Badges";

import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, CheckCircle2 } from 'lucide-react';
import { api } from '../../api/client';
import { useSession } from '../../auth/session';
import { AdminDialog, Field, Feedback, Pager, Screen, State } from '../../routes/administration-ui';
import { useMutation, values } from '../../routes/administration-form';
import { useDirectory } from '../../routes/registration-data';
import { ServiceCard } from '../workspace/ServiceDetailUI';
import { money, vnDate, endDate, type Period, type Plan, type UsageRow } from './platform-data';
import type { Page } from '../../types/domain';
import './subscription-upgrade.css';

type Upgrade = {
  id: string; tenantId: string; tenant?: { name: string; code: string }; status: string; version: number;
  reason: string; contactName: string; contactEmail: string; response: string | null; createdAt: string; updatedAt: string; effectiveMode?: 'IMMEDIATE' | 'NEXT_TERM' | null; effectiveOn?: string | null;
  agreedMonthlyPrice?: number | null; agreedDiscountBps?: number | null; proratedAdjustment?: number | string | null;
  addendumNumber?: string | null; addendumSignedOn?: string | null; appliedAt?: string | null; scheduledPeriodId?: string | null;
  snapshot: { current: Period; target: Plan; usage: { equipment: number | null; users: number | null; branches: number };
    reached: string[]; observedAt: string };
};
type Overview = { usage: UsageRow; asOf: string; eligible: boolean; reached: string[]; targets: Plan[]; pending: Upgrade | null };
const labels: Record<string, string> = {
  PENDING: 'Chờ tiếp nhận', PROCESSING: 'Đang trao đổi', APPROVED: 'Đã duyệt · chờ phụ lục', COMPLETED: 'Đã nâng cấp', REJECTED: 'Từ chối', CANCELLED: 'Đã rút',
};
const upgradeStatus = (row: Upgrade) => row.status === 'APPROVED' && row.appliedAt ? 'Đã lập phụ lục · chờ hiệu lực' : labels[row.status];
const dimensions: Record<string, string> = { equipment: 'Thiết bị', users: 'Tài khoản nội bộ', branches: 'Cơ sở' };
const number = (n: number | null | undefined) => n == null ? 'Chưa có dữ liệu' : n.toLocaleString('vi-VN');
const reloadButton = (reload: () => void) => <button className="ws-button ws-button--secondary" onClick={reload}>Làm mới</button>;

function usageStats(row: UsageRow) {
  return [
    { label: 'Thiết bị', used: row.equipment, limit: row.current?.equipmentLimit },
    { label: 'Tài khoản nội bộ', used: row.users?.total ?? null, limit: row.current?.userLimit },
    { label: 'Cơ sở', used: row.branches, limit: row.current?.branchLimit },
  ];
}

export function TenantSubscriptionDesk({ revision, retry }: { revision: number; retry: () => void }) {
  const { value, loading, error } = useDirectory<Overview>('organization', '/subscription', revision);
  const [copyState, setCopyState] = useState<'ready' | 'copied' | 'manual'>('ready');
  if (loading) return <p role="status">Đang tải hạn mức thuê bao…</p>;
  if (error || !value) return <p role="alert">Không tải được hạn mức thuê bao. <button onClick={retry}>Thử lại</button></p>;
  const { usage, pending, eligible, reached } = value;
  const { tenant, current, next } = usage;
  const plan = current ? `Gói ${current.planName} · đến ${endDate(current.endsExclusive)}` : 'Chưa có gói đang hiệu lực';
  const message = pending ? `Đề xuất lên ${pending.snapshot.target.name} · ${upgradeStatus(pending)}`
    : !current ? 'Liên hệ quản trị nền tảng để xác minh kỳ thuê bao.'
    : reached.length ? `${reached.map(key => dimensions[key]).join(', ')} đã đạt hoặc vượt hạn mức. ` +
      (eligible ? 'Chọn gói phù hợp để gửi đề xuất cho quản trị nền tảng.' : 'Liên hệ quản trị nền tảng để được tư vấn.')
    : usage.equipment == null || usage.users == null ? 'Chưa đủ số liệu để đối chiếu hạn mức.'
    : 'Theo dõi mức sử dụng trước khi mở thêm cơ sở hoặc cấp tài khoản.';
  const summary = [
    `${tenant.name} (${tenant.code}) · ${plan}`,
    ...usageStats(usage).map(s => s.label + ': ' + number(s.used) + (s.limit == null ? '' : ' / ' + number(s.limit))),
    'Ngày đối chiếu: ' + vnDate(value.asOf),
    pending ? message : 'Nhờ quản trị nền tảng tư vấn về hạn mức và kỳ thuê bao phù hợp.',
  ].join('\n');
  async function copySummary() {
    try {
      await navigator.clipboard.writeText(summary);
      setCopyState('copied');
    } catch {
      setCopyState('manual');
    }
  }
  return <section className="subscription-upgrade tenant-subscription" aria-label="Hạn mức và liên hệ nền tảng">
    <header>
      <div><h2>{plan}</h2><p>{message}</p>
        {next && <p>Kỳ tiếp theo · {next.planName} từ {vnDate(next.startsOn)}</p>}
      </div>
      <div className="cd-actions">
        <button type="button" className="ws-button ws-button--secondary" onClick={copySummary}>
          {copyState === 'copied' ? 'Đã sao chép' : 'Sao chép số liệu'}
        </button>
        <Link className="ws-button ws-button--primary" to="/app/subscription">
          {pending ? 'Theo dõi đề xuất' : eligible ? 'Đề xuất nâng cấp' : 'Xem thuê bao'} <ArrowUpRight size={16}/>
        </Link>
      </div>
    </header>
    {copyState === 'manual' && <textarea readOnly rows={5} aria-label="Số liệu liên hệ quản trị nền tảng"
      value={summary} onFocus={e => e.currentTarget.select()} />}
    <UsageCards row={usage} />
  </section>;
}

function UsageCards({ row }: { row: UsageRow }) {
  return <div className="upgrade-usage-grid">{usageStats(row).map(s => {
    const known = s.used != null && s.limit != null;
    const percent = known ? Math.round(s.used! / s.limit! * 100) : null;
    return <section key={s.label} className="upgrade-usage-card" data-limit={known && s.used! >= s.limit!}>
      <span>{s.label}</span><strong>{number(s.used)} <small>/ {number(s.limit)}</small></strong>
      <div className="upgrade-meter" role="progressbar" aria-label={s.label}
        aria-valuenow={percent == null ? undefined : Math.min(100, percent)} aria-valuemin={0} aria-valuemax={100}
        aria-valuetext={known ? number(s.used) + ' trên ' + number(s.limit) : 'Chưa có dữ liệu'}>
        <span style={{ width: (percent == null ? 0 : Math.min(100, percent)) + '%' }} />
      </div>
      <small>{!known ? 'Chưa xác định được hạn mức hoặc số liệu' : s.used! > s.limit! ? 'Vượt ' + number(s.used! - s.limit!) + ' so với hạn mức' : s.used === s.limit ? 'Đã chạm hạn mức' : 'Còn ' + number(s.limit! - s.used!)}</small>
    </section>;
  })}</div>;
}
function UpgradeQuota({ label, used, limit }: { label: string; used: number | null; limit: number }) {
  const known = used !== null;
  const reached = known && used! >= limit;
  const pct = known ? Math.min(100, Math.round((used! / Math.max(1, limit)) * 100)) : 0;
  return <div className="upgrade-quota" data-limit={reached}>
    <div className="upgrade-quota-heading"><span>{label}</span><strong>{known ? number(used) : 'Chưa có dữ liệu'} <small>/ {number(limit)}</small></strong></div>
    <div className="upgrade-meter" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={limit}
      aria-valuenow={known ? Math.min(used!, limit) : undefined} aria-valuetext={known ? number(used) + ' trên ' + number(limit) : 'Chưa có dữ liệu'}>
      <span style={{ width: pct + '%' }} />
    </div>
    <small>{!known ? 'Chưa nhận được số liệu tại thời điểm gửi' : reached ? 'Đã chạm hoặc vượt hạn mức' : pct + '% hạn mức'}</small>
  </div>;
}
function PlanSummary({ plan }: { plan: Plan }) {
  return <><strong>{plan.name}</strong><span className="upgrade-plan-price">{money(plan.monthlyPrice)}<small> / tháng</small></span>
    <ul><li>{number(plan.equipmentLimit)} thiết bị</li><li>{number(plan.userLimit)} tài khoản nội bộ</li><li>{number(plan.branchLimit)} cơ sở</li></ul></>;
}
export function TenantSubscriptionPage() {
  const [revision, refresh] = useState(0), [selected, select] = useState<Plan | null>(null), [success, setSuccess] = useState(false);
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const data = useDirectory<Overview>('organization', '/subscription', revision);
  const history = useDirectory<Page<Upgrade>>('organization', '/subscription/upgrade-requests?pageSize=20&page=' + page, revision);
  const reload = () => refresh(v => v + 1);
  const info = data.value, current = info?.usage.current;
  const basicOrStandard = current && ['BASIC', 'STANDARD'].includes(current.planCode.toUpperCase());
  return <SetupPage wide className="portal-org" title="Gói thuê bao" actions={reloadButton(reload)}>
    <div className="subscription-upgrade">
      <State {...data} retry={reload} />
      {info && <>
        <ServiceCard title={current ? 'Gói đang sử dụng · ' + current.planName : 'Chưa có gói có hiệu lực'}>
          {current ? <p className="upgrade-period">Có hiệu lực {vnDate(current.startsOn)} – {endDate(current.endsExclusive)}</p>
            : <p>Chưa có điều khoản thuê bao đang có hiệu lực. Vui lòng liên hệ quản trị nền tảng để xác minh.</p>}
          <UsageCards row={info.usage} />
          <p className="upgrade-observed">Cập nhật lúc {new Date(info.asOf).toLocaleString('vi-VN')}</p>
          {info.usage.next && <p>Gói kỳ tiếp theo: <strong>{info.usage.next.planName}</strong> · từ {vnDate(info.usage.next.startsOn)}</p>}
        </ServiceCard>
        {basicOrStandard && <ServiceCard title="Đề xuất nâng cấp gói">
          {info.pending ? <div className="upgrade-status-message"><strong>{labels[info.pending.status]}</strong>
            <p>Đề xuất lên {info.pending.snapshot.target.name} đã được ghi nhận. Theo dõi phản hồi trong lịch sử bên dưới.</p></div> :
            !info.reached.length ? <p>Gói hiện tại vẫn còn hạn mức. Bạn có thể gửi đề xuất nâng cấp khi thiết bị, tài khoản nội bộ hoặc cơ sở chạm hạn mức.</p> :
            !info.targets.length ? <p>Chưa có gói cao hơn phù hợp với mức sử dụng hiện tại. Vui lòng liên hệ quản trị nền tảng để được tư vấn.</p> :
            <><p><strong>{info.reached.map(k => dimensions[k]).join(', ')}</strong> đã đạt hoặc vượt hạn mức. Chọn gói cao hơn để gửi đề xuất.</p>
              <div className="upgrade-plan-grid">{info.targets.map(plan => <article key={plan.id} className="upgrade-plan-card">
                <PlanSummary plan={plan} /><button className="ws-button" disabled={!info.eligible} onClick={() => select(plan)}>Đề xuất gói {plan.name}</button>
              </article>)}</div></>}
        </ServiceCard>}
        {current && !basicOrStandard && <ServiceCard title="Gói hiện tại"><p>Gói {current.planName} không thuộc luồng đề xuất nâng cấp Basic / Standard.</p></ServiceCard>}
      </>}
      <ServiceCard title="Lịch sử đề xuất nâng cấp">
        <State {...history} retry={reload} />
        {history.value && <>{history.value.items.length ? <div className="upgrade-history">{history.value.items.map(row =>
          <UpgradeHistory key={row.id} row={row} reload={reload} />)}</div> : <p>Chưa có đề xuất nâng cấp.</p>}
          {(page > 1 || history.value.total > 20) && <Pager page={page} total={history.value.total} change={n => setParams({page:String(n)})} />}</>}
      </ServiceCard>
    </div>
    {selected && info && <UpgradeForm plan={selected} info={info} close={() => select(null)} done={() => { select(null); setSuccess(true); reload(); }} />}
    {success && <AdminDialog title="Đã gửi đề xuất nâng cấp" close={() => setSuccess(false)} className="upgrade-dialog">
      <div className="upgrade-success"><CheckCircle2 size={30} /><p>Quản trị nền tảng sẽ tiếp nhận và liên hệ theo thông tin bạn cung cấp.</p>
        <button className="ws-button" onClick={() => setSuccess(false)}>Đã hiểu</button></div>
    </AdminDialog>}
  </SetupPage>;
}
function UpgradeForm({ plan, info, close, done }: { plan: Plan; info: Overview; close: () => void; done: () => void }) {
  const mutation = useMutation(), { profile } = useSession();
  const attempt = useRef({ payload: '', key: '' });
  return <AdminDialog title={'Đề xuất nâng cấp lên ' + plan.name} close={close} busy={mutation.busy} className="upgrade-dialog">
    <form className="live-form upgrade-form" onSubmit={event => {
      event.preventDefault();
      const fields = values(event);
      const payload = { ...fields, targetPlanId: plan.id, targetPlanVersion: plan.version, sourcePeriodId: info.usage.current!.id };
      const serialized = JSON.stringify(payload);
      if (attempt.current.payload !== serialized) attempt.current = { payload: serialized, key: crypto.randomUUID() };
      void mutation.run(async () => {
        await api.organization('/subscription/upgrade-requests', { method: 'POST', body: { ...payload, idempotencyKey: attempt.current.key } });
        done();
      });
    }}>
      <div className="upgrade-form-summary"><PlanSummary plan={plan} /></div>
      <p>Gửi đề xuất chưa làm thay đổi gói hoặc phát sinh khoản thu. Giá trên là giá niêm yết; điều khoản áp dụng sẽ được hai bên thống nhất.</p>
      <Field name="contactName" label="Người liên hệ" value={profile?.fullName} max={150} required />
      <Field name="contactEmail" label="Email liên hệ" value={profile?.email} max={254} type="email" required />
      <label><span>Nhu cầu nâng cấp *</span><textarea name="reason" required minLength={10} maxLength={1000} rows={3} placeholder="Mô tả nhu cầu mở rộng của doanh nghiệp…" /></label>
      <Feedback action={mutation} />
      <div className="ws-actions"><button type="button" className="ws-button ws-button--secondary" disabled={mutation.busy} onClick={close}>Quay lại</button>
        <button className="ws-button" disabled={mutation.busy}>{mutation.busy ? 'Đang gửi…' : 'Gửi đề xuất nâng cấp'}</button></div>
    </form>
  </AdminDialog>;
}
function UpgradeHistory({ row, reload }: { row: Upgrade; reload: () => void }) {
  const mutation = useMutation(), [confirm, setConfirm] = useState(false);
  return <article className="upgrade-history-item">
    <div className="upgrade-history-heading"><strong>{row.snapshot.current.planName} → {row.snapshot.target.name}</strong>
      <span className="platform-state">{upgradeStatus(row)}</span></div>
    <small>Gửi ngày {vnDate(row.createdAt)} · Cập nhật {vnDate(row.updatedAt)}</small>
    <p>{row.reason}</p>
    {row.effectiveMode && <div className="upgrade-response"><strong>Phương án được duyệt</strong><p>{row.effectiveMode === 'IMMEDIATE' ? 'Áp dụng ngay' : 'Áp dụng từ kỳ tiếp theo'} · {vnDate(row.effectiveOn ?? '')} · {money(row.agreedMonthlyPrice ?? 0)}/tháng · chiết khấu {(Number(row.agreedDiscountBps ?? 0)/100).toLocaleString('vi-VN')}%</p>
      {row.effectiveMode === 'IMMEDIATE' && <p>Chênh lệch phần kỳ còn lại được ghi nhận: {money(Number(row.proratedAdjustment ?? 0))}.</p>}</div>}
    {row.response && <div className="upgrade-response"><strong>Phản hồi</strong><p>{row.response}</p></div>}
    {row.status === 'PENDING' && <button className="ws-button ws-button--secondary" onClick={() => setConfirm(true)}>Rút đề xuất</button>}
    {confirm && <AdminDialog title="Rút đề xuất nâng cấp?" close={() => setConfirm(false)} busy={mutation.busy} className="upgrade-dialog">
      <div className="upgrade-success"><p>Đề xuất đang chờ tiếp nhận sẽ được rút. Gói đang sử dụng giữ nguyên.</p><Feedback action={mutation} />
        <div className="ws-actions"><button className="ws-button ws-button--secondary" disabled={mutation.busy} onClick={() => setConfirm(false)}>Giữ đề xuất</button>
          <button className="ws-button" disabled={mutation.busy} onClick={() => void mutation.run(async () => {
            await api.organization('/subscription/upgrade-requests/' + row.id + '/cancel', { method: 'POST', body: { version: row.version } });
            setConfirm(false); reload();
          })}>Xác nhận rút</button></div></div>
    </AdminDialog>}
  </article>;
}
export function PlatformUpgradeRequestsPage() {
  const [params, setParams] = useSearchParams(), [revision, refresh] = useState(0), [selected, select] = useState<Upgrade | null>(null);
  const page = Math.max(1, Number(params.get('page')) || 1), status = params.get('status') ?? 'OPEN';
  const query = new URLSearchParams({ page: String(page), pageSize: '20', ...(status ? {status} : {}),
    ...(params.get('tenantId') ? { tenantId: params.get('tenantId')! } : {}) });
  const data = useDirectory<Page<Upgrade>>('organization', '/platform/upgrade-requests?' + query, revision);
  const reload = () => refresh(v => v + 1);
  return <Screen title="Duyệt đề xuất nâng cấp gói" actions={<><Link className="ws-button ws-button--secondary" to="/dashboard">Về tổng quan</Link>{reloadButton(reload)}</>}>
    <ServiceCard flushBody title="Yêu cầu từ doanh nghiệp">
      <div className="platform-toolbar"><label>Trạng thái<select value={status} onChange={e => {
        const next = new URLSearchParams(params); next.set('status', e.target.value); next.delete('page'); setParams(next);
      }}><option value="OPEN">Cần xử lý</option><option value="">Tất cả</option>{Object.entries(labels).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        {params.get('tenantId') && <button className="ws-button ws-button--secondary" onClick={() => setParams({status})}>Bỏ lọc doanh nghiệp</button>}</div>
      <State {...data} retry={reload} />
      {data.value && <>{data.value.items.length ? <div className="ws-table-wrap"><table className="ws-table upgrade-table platform-actions-table">
        <thead><tr><th>Doanh nghiệp</th><th>Nâng cấp</th><th>Đã chạm hạn mức</th><th>Ngày gửi</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody>{data.value.items.map(row => <tr key={row.id}>
          <td><Link to={'/admin/tenants/' + row.tenantId}>{row.tenant?.name}</Link><small>{row.tenant?.code}</small></td>
          <td>{row.snapshot.current.planName} → {row.snapshot.target.name}</td>
          <td>{row.snapshot.reached.map(k => dimensions[k]).join(', ')}</td><td>{vnDate(row.createdAt)}</td>
          <td><StatusBadge status={row.status} label={upgradeStatus(row)} /></td>
          <td><button className="ws-button ws-button--secondary" onClick={() => select(row)}>{row.status === 'PENDING' ? 'Xem đề xuất' : row.status === 'PROCESSING' ? 'Tiếp tục xét duyệt' : 'Xem hồ sơ'}</button></td>
        </tr>)}</tbody></table></div> : <p>Không có đề xuất trong nhóm đã chọn.</p>}
        {(page > 1 || data.value.total > 20) && <Pager page={page} total={data.value.total} change={n => { const p = new URLSearchParams(params); p.set('page',String(n)); setParams(p); }} />}</>}
    </ServiceCard>
    {selected && <UpgradeReview row={selected} close={() => select(null)} done={reload} />}
  </Screen>;
}
function UpgradeReview({ row, close, done }: { row: Upgrade; close: () => void; done: () => void }) {
  const [active, setActive] = useState(row), mutation = useMutation(), applyMutation = useMutation(), [rejecting, setRejecting] = useState(false);
  const [mode, setMode] = useState<'IMMEDIATE' | 'NEXT_TERM'>('NEXT_TERM');
  const [price, setPrice] = useState(String(active.snapshot.target.monthlyPrice));
  const [discount, setDiscount] = useState('0');
  const s = active.snapshot;
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
  const canComplete = active.status === 'APPROVED' && !!active.appliedAt && active.effectiveMode === 'NEXT_TERM' && !!active.effectiveOn && active.effectiveOn.slice(0,10) <= today;
  const effectiveOn = mode === 'IMMEDIATE'
    ? new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })
    : s.current.endsExclusive.slice(0, 10);
  const agreedNet = Math.max(0, Number(price) || 0) * (10000 - (Number(discount) || 0));
  const currentNet = s.current.monthlyPrice * (10000 - s.current.discountBps);
  const daysAll = Math.max(1, (Date.parse(s.current.endsExclusive) - Date.parse(s.current.startsOn)) / 86400000);
  const daysLeft = Math.max(0, (Date.parse(s.current.endsExclusive) - Date.parse(effectiveOn)) / 86400000);
  const estimate = Math.round((agreedNet - currentNet) * s.current.months * daysLeft / (10000 * daysAll));
  return <AdminDialog title={'Xử lý nâng cấp · ' + active.tenant?.name} close={close} busy={mutation.busy || applyMutation.busy} className="upgrade-dialog">
    <div className="upgrade-review-content">
      <div className="upgrade-history-heading"><strong>{s.current.planName} → {s.target.name}</strong><StatusBadge status={active.status} label={upgradeStatus(active)} /></div>
      <dl className="upgrade-facts"><div><dt>Người liên hệ</dt><dd>{active.contactName}</dd></div><div><dt>Email</dt><dd>{active.contactEmail}</dd></div>
        <div><dt>Ngày bắt đầu kỳ hiện tại</dt><dd>{vnDate(s.current.startsOn)}</dd></div>
        <div><dt>Ngày cuối kỳ hiện tại</dt><dd>{endDate(s.current.endsExclusive)}</dd></div></dl>
      <div className="upgrade-quota-grid" aria-label="Hạn mức tại lúc gửi">
        <UpgradeQuota label="Thiết bị" used={s.usage.equipment} limit={s.current.equipmentLimit} />
        <UpgradeQuota label="Tài khoản nội bộ" used={s.usage.users} limit={s.current.userLimit} />
        <UpgradeQuota label="Chi nhánh" used={s.usage.branches} limit={s.current.branchLimit} />
      </div>
      <div><strong>Nhu cầu doanh nghiệp</strong><p className="upgrade-text">{active.reason}</p></div>
      <div className="upgrade-form-summary"><PlanSummary plan={s.target} /></div>
      {active.effectiveMode && <div className="upgrade-response"><strong>Phương án đã duyệt</strong><p>{active.effectiveMode === 'IMMEDIATE' ? 'Có hiệu lực ngay' : 'Áp dụng từ kỳ kế tiếp'} · {vnDate(active.effectiveOn ?? '')} · {money(active.agreedMonthlyPrice ?? 0)}/tháng · chiết khấu {(Number(active.agreedDiscountBps ?? 0)/100).toLocaleString('vi-VN')}%</p>
        {active.effectiveMode === 'IMMEDIATE' && <p>Ước tính chênh lệch phần kỳ còn lại: {money(Number(active.proratedAdjustment ?? 0))}. Đây là giá trị đối soát theo điều khoản đã duyệt, không phải hóa đơn.</p>}</div>}
      {active.response && <div className="upgrade-response"><strong>Phản hồi đã gửi</strong><p>{active.response}</p></div>}
      {active.status === 'PENDING' && !rejecting && <section className="upgrade-stage">
        <div><h3>Chọn bước xử lý</h3><p>Tiếp nhận để chuyển đề xuất sang bước trao đổi và xét duyệt điều khoản. Nếu từ chối, hãy ghi lý do để doanh nghiệp nắm được quyết định.</p></div>
        <Feedback action={mutation} />
        <div className="ws-actions">
          <button type="button" className="ws-button ws-button--secondary" disabled={mutation.busy} onClick={() => setRejecting(true)}>Từ chối đề xuất</button>
          <button type="button" className="ws-button" disabled={mutation.busy} onClick={() => void mutation.run(async () => {
            const updated = await api.organization<Upgrade>('/platform/upgrade-requests/' + active.id + '/review', {
              method: 'POST', body: { version: active.version, status: 'PROCESSING', response: 'Đề xuất đã được tiếp nhận để trao đổi và xét duyệt điều khoản.' },
            });
            setActive({ ...updated, tenant: row.tenant }); done();
          })}>{mutation.busy ? 'Đang tiếp nhận…' : 'Tiếp nhận đề xuất'}</button>
        </div>
      </section>}
      {active.status === 'PROCESSING' && !rejecting && <form className="live-form upgrade-form upgrade-stage" onSubmit={e => {
        e.preventDefault(); const fields = values(e);
        void mutation.run(async () => {
          const updated = await api.organization<Upgrade>('/platform/upgrade-requests/' + active.id + '/review', { method: 'POST', body: {
            version: active.version, status: 'APPROVED', response: fields.response,
            effectiveMode: mode, effectiveOn, agreedMonthlyPrice: Number(price), agreedDiscountBps: Number(discount),
          } });
          setActive({ ...updated, tenant: row.tenant }); done();
        });
      }}>
        <div><h3>Đề xuất đã tiếp nhận · Xét duyệt điều khoản</h3><p>Thống nhất giá và thời điểm áp dụng với doanh nghiệp trước khi duyệt. Sau đó, hồ sơ sẽ yêu cầu ghi nhận phụ lục đã ký.</p></div>
        <div className="upgrade-approval-terms">
          <h3>Điều khoản duyệt</h3>
          <p>Duyệt chỉ ghi nhận phương án đã thống nhất. Gói chỉ đổi sau khi phụ lục đã ký được tải lên và áp dụng.</p>
          <label><span>Thời điểm nâng cấp *</span><select value={mode} onChange={e => setMode(e.target.value as 'IMMEDIATE' | 'NEXT_TERM')}>
            <option value="NEXT_TERM">Từ kỳ tiếp theo · {vnDate(s.current.endsExclusive)}</option><option value="IMMEDIATE">Ngay hôm nay · tính chênh lệch kỳ còn lại</option>
          </select></label>
          <div className="upgrade-approval-grid">
            <label><span>Giá đã thỏa thuận / tháng *</span><input type="number" min="0" max="1000000000" step="1" value={price} onChange={e => setPrice(e.target.value)} required /></label>
            <label><span>Chiết khấu (%) *</span><input type="number" min="0" max="100" step="0.01" value={(Number(discount) / 100).toString()} onChange={e => setDiscount(String(Math.round(Number(e.target.value || 0) * 100)))} required /></label>
          </div>
          <div className="upgrade-estimate"><span>Ngày hiệu lực</span><strong>{vnDate(effectiveOn)}</strong>
            {mode === 'IMMEDIATE' && <><span>Chênh lệch ước tính cho phần kỳ còn lại</span><strong>{money(estimate)}</strong></>}
          </div>
        </div>
        <label><span>Thông tin gửi doanh nghiệp *</span><textarea name="response" required minLength={10} maxLength={1000} rows={3} placeholder="Tóm tắt giá, chiết khấu và ngày hiệu lực đã thống nhất…" /></label>
        <Feedback action={mutation} />
        <div className="ws-actions">
          <button type="button" className="ws-button ws-button--secondary" disabled={mutation.busy} onClick={() => setRejecting(true)}>Từ chối đề xuất</button>
          <button className="ws-button" disabled={mutation.busy || Number(discount) < 0 || Number(discount) > 10000}>{mutation.busy ? 'Đang lưu…' : 'Duyệt điều khoản'}</button>
        </div>
      </form>}
      {rejecting && ['PENDING','PROCESSING'].includes(active.status) && <form className="live-form upgrade-form upgrade-stage" onSubmit={e => {
        e.preventDefault(); const fields = values(e);
        void mutation.run(async () => {
          const updated = await api.organization<Upgrade>('/platform/upgrade-requests/' + active.id + '/review', { method: 'POST', body: {
            version: active.version, status: 'REJECTED', response: fields.response,
          } });
          setActive({ ...updated, tenant: row.tenant }); setRejecting(false); done();
        });
      }}>
        <div><h3>Từ chối đề xuất nâng cấp</h3><p>Ghi rõ lý do để doanh nghiệp hiểu quyết định và có thể trao đổi lại nếu cần.</p></div>
        <label><span>Lý do từ chối *</span><textarea name="response" required minLength={10} maxLength={1000} rows={4} placeholder="Nhập lý do từ chối…" /></label>
        <Feedback action={mutation} />
        <div className="ws-actions">
          <button type="button" className="ws-button ws-button--secondary" disabled={mutation.busy} onClick={() => setRejecting(false)}>Quay lại</button>
          <button className="ws-button platform-danger" disabled={mutation.busy}>{mutation.busy ? 'Đang từ chối…' : 'Xác nhận từ chối'}</button>
        </div>
      </form>}
      {canComplete && <section className="upgrade-stage">
        <div><h3>Gói mới đã đến ngày hiệu lực</h3><p>Kỳ thuê bao mới đang có hiệu lực. Xác nhận để đóng hồ sơ đề xuất.</p></div>
        <Feedback action={mutation} />
        <button type="button" className="ws-button" disabled={mutation.busy} onClick={() => void mutation.run(async () => {
          const updated = await api.organization<Upgrade>('/platform/upgrade-requests/' + active.id + '/review', { method: 'POST', body: {
            version: active.version, status: 'COMPLETED', response: 'Đã xác nhận gói mới có hiệu lực theo phụ lục đã ký.',
          } });
          setActive({ ...updated, tenant: row.tenant }); done();
        })}>{mutation.busy ? 'Đang xác nhận…' : 'Xác nhận gói mới đã có hiệu lực'}</button>
      </section>}
      {active.status === 'APPROVED' && !active.appliedAt && <form className="live-form upgrade-form upgrade-addendum-form" onSubmit={e => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        form.set('version', String(active.version));
        void applyMutation.run(async () => {
          const updated = await api.organization<Upgrade>('/platform/upgrade-requests/' + active.id + '/apply', {method:'POST',body:form});
          setActive({ ...updated, tenant: row.tenant }); done();
        });
      }}>
        <h3>Ghi nhận phụ lục đã ký và áp dụng gói</h3>
        <p>Đính kèm phụ lục PDF đã được hai bên ký. Khi lưu, hệ thống tạo phiên bản hợp đồng và kỳ gói mới ngay trong hồ sơ này.</p>
        {active.effectiveMode === 'IMMEDIATE' && <p className="upgrade-response">Nâng cấp có hiệu lực từ hôm nay. Chênh lệch phần kỳ còn lại cần được ghi rõ trong phụ lục: <strong>{money(Number(active.proratedAdjustment ?? 0))}</strong>.</p>}
        {active.effectiveMode === 'NEXT_TERM' && <p className="upgrade-response">Gói mới được lên lịch từ ngày {vnDate(active.effectiveOn ?? s.current.endsExclusive)}; gói hiện tại tiếp tục có hiệu lực đến hết kỳ.</p>}
        <label><span>Số phụ lục *</span><input name="addendumNumber" maxLength={100} required /><small className="admin-field-example">Ví dụ PL-2026-004</small></label>
        <label><span>Ngày ký phụ lục *</span><input name="addendumSignedOn" type="date" max={today} defaultValue={today} required /></label>
        <label className="upgrade-addendum-file"><span>Phụ lục đã ký (PDF, tối đa 2 MiB) *</span><input name="file" type="file" accept="application/pdf,.pdf" required /></label>
        <Feedback action={applyMutation} />
        <button className="ws-button" disabled={applyMutation.busy}>{applyMutation.busy ? 'Đang lập phụ lục…' : 'Ghi nhận phụ lục và áp dụng gói'}</button>
      </form>}
      {active.appliedAt && <div className="upgrade-response"><strong>Phụ lục đã được ghi nhận</strong><p>Số {active.addendumNumber} · ký ngày {vnDate(active.addendumSignedOn ?? '')} · ghi nhận {vnDate(active.appliedAt)}.</p>
        {active.effectiveMode === 'NEXT_TERM' && <p>Gói {s.target.name} đã được lên lịch, hiệu lực từ {vnDate(active.effectiveOn ?? s.current.endsExclusive)}.</p>}
        {active.effectiveMode === 'IMMEDIATE' && <p>Gói mới đã có hiệu lực. Chênh lệch đối soát phần kỳ còn lại: {money(Number(active.proratedAdjustment ?? 0))}.</p>}
      </div>}
    </div>
  </AdminDialog>;
}
export function PlatformUpgradeQueue() {
  const data = useDirectory<Page<Upgrade>>('organization', '/platform/upgrade-requests?status=OPEN&pageSize=5');
  return <ServiceCard title="Duyệt đề xuất nâng cấp" actions={<Link className="ws-button ws-button--secondary" to="/admin/upgrade-requests">Mở hàng chờ duyệt {data.value ? '(' + data.value.total + ')' : ''} →</Link>}>
    <State {...data} />{data.value && (data.value.items.length ? <ul className="admin-work-list">{data.value.items.map(r =>
      <li key={r.id}><div><Link to={'/admin/upgrade-requests?tenantId=' + r.tenantId}>{r.tenant?.name}</Link>
        <small>{r.snapshot.current.planName} → {r.snapshot.target.name}</small></div><StatusBadge status={r.status} label={upgradeStatus(r)} /></li>)}</ul> :
      <p>Không có đề xuất đang chờ xử lý.</p>)}
  </ServiceCard>;
}
