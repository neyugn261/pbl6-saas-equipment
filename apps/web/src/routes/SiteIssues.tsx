import { useSupportRequest } from './use-support-request';
import { roomPaths, type Room } from './room-paths';
import { states } from './issue-states';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { useSession } from '../auth/session';
import { useDirectory, errorText } from './registration-data';
import type { EquipmentRecord, Page } from '../types/domain';
import { PageTitle } from '../components/PageTitle';
import { StatusBadge } from '../components/Badges';
import { DirectoryPagination } from './registration-shared';
import './site-issues.css';

export const reports = '/service-requests/issue-reports';
export type Issue = {
  id: string;
  equipmentId: string;
  reportCode: string;
  equipmentName: string;
  siteName: string;
  reporterName: string;
  title: string;
  description: string;
  createdAt: string;
  awaitingConfirmation?: boolean;
  displayStatus: keyof typeof states;
  reviewNote?: string;
  siteNote?: string;
  photos: { id: string }[];
  serviceRequestId?: string;
  requestNo?: string;
};
export function PendingCount() {
  const { profile } = useSession();
  const status = profile?.roles.includes('CUSTOMER_ADMIN') ? 'PENDING' : 'SITE_PENDING';
  const [revision, set] = useState(0);
  useEffect(() => {
    const refresh = () => set(v => v + 1);
    const timer = setInterval(refresh, 30000);
    window.addEventListener('issues-changed', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('issues-changed', refresh);
    };
  }, []);
  const { value } = useDirectory<Page<Issue>>(
    'requestsLive', reports + '?displayStatus=' + status + '&page=1&pageSize=1', revision,
  );
  return value ? <strong className="site-count">{value.total}</strong> : null;
}
export function IssueImages({ busy }: { busy: boolean }) {
  const [previews, setPreviews] = useState<{ name: string; url: string }[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    return () => previews.forEach(({ url }) => URL.revokeObjectURL(url));
  }, [previews]);
  return (
    <>
      <label>
        Ảnh minh họa · tối đa 3 ảnh PNG/JPEG, mỗi ảnh 5 MiB
        <input
          type="file"
          name="images"
          multiple
          disabled={busy}
          accept="image/jpeg,image/png"
          onChange={({ currentTarget }) => {
            const selected = Array.from(currentTarget.files ?? []);
            const message = selected.length > 3
              ? 'Chỉ chọn tối đa 3 ảnh.'
              : selected.some((file) => !file.size || file.size > 5242880 ||
                  !['image/png', 'image/jpeg'].includes(file.type))
                ? 'Hãy chọn ảnh PNG hoặc JPEG hợp lệ, tối đa 5 MiB mỗi ảnh.'
                : '';
            currentTarget.setCustomValidity(message);
            setError(message);
            setPreviews(message ? [] : selected.map((file) => ({
              name: file.name,
              url: URL.createObjectURL(file),
            })));
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {previews.map(({ url, name }) => (
        <a key={url} href={url} target="_blank" rel="noreferrer">
          <img src={url} alt={name} width={140} height={110} />
        </a>
      ))}
    </>
  );
}
function Photo({ path }: { path: string }) {
  const [url, set] = useState('');
  useEffect(() => {
    let active = true,
      src = '';
    api
      .requestsLive<Blob>(path, { responseType: 'blob' })
      .then((b) => {
        if (active) {
          src = URL.createObjectURL(b);
          set(src);
        }
      })
      .catch(() => {
        if (active) set('error');
      });
    return () => {
      active = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [path]);
  return url === 'error' ? (
    <span>Không tải được ảnh.</span>
  ) : url ? (
    <a href={url} target="_blank" rel="noreferrer">
      <img width="180" alt="Ảnh sự cố" src={url} />
    </a>
  ) : null;
}
function Pager({
  page,
  total,
  set,
}: {
  page: number;
  total: number;
  set: (n: number) => void;
}) {
  return total > 0 || page > 1 ? <DirectoryPagination page={page} total={total} label="kết quả" onChange={set} /> : null;
}
export function IssueInbox() {
  const { profile } = useSession(),
    admin = profile?.roles.includes('CUSTOMER_ADMIN'), manager=profile?.roles.includes('CUSTOMER_SITE_MANAGER');
  const [params, set] = useSearchParams(),
    id = params.get('id');
  const [filter, change] = useState(''),
    [page, go] = useState(1),
    [rev, reload] = useState(0),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const applied = new URLSearchParams(filter);
  const request = useSupportRequest(() => reload(v => v + 1));
  const sites = useDirectory<{ id: string; name: string }[]>(
    'organization',
    admin && profile?.customerId && !id ? '/customers/' + profile.customerId + '/branch-directory' : null,
    rev,
  );
  const list = useDirectory<Page<Issue>>(
    'requestsLive',
    id ? null : reports + '?pageSize=20&page=' + page + '&' + filter,
    rev,
  );
  const detail = useDirectory<Issue>(
      'requestsLive',
      id ? reports + '/' + id : null,
      rev,
    ),
    row = detail.value;
  async function triage(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=new FormData(e.currentTarget);
    wait(true);fail('');
    try{
      await api.requestsLive(reports+'/'+id+'/triage',{method:'POST',body:{decision:form.get('decision'),reviewNote:form.get('note')}});
      window.dispatchEvent(new Event('issues-changed'));
      reload(v=>v+1);
    }catch(err){fail(errorText(err))}finally{wait(false)}
  }
  async function close(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    wait(true);
    fail('');
    try {
      await api.requestsLive(reports + '/' + id + '/close', {
        method: 'POST',
        body: { reviewNote: new FormData(e.currentTarget).get('note') },
      });
      window.dispatchEvent(new Event('issues-changed'));
    } catch (err) {
      fail(errorText(err));
    } finally {
      wait(false);
      reload((v) => v + 1);
    }
  }
  return (
    <section className={admin || manager ? 'site-work portal-issues' : 'site-work'}>
      {admin && request.content}
      <header className="ws-heading page-title-header"><PageTitle title={admin ? 'Báo lỗi nội bộ' : manager ? 'Báo lỗi cơ sở' : 'Báo lỗi của tôi'} />
        {manager && !id && <>
          <div className="page-title-actions"><Link className="ws-button ws-button--primary" to="/portal/site-info#section=equipment">Chọn thiết bị báo lỗi</Link></div>
          <p className="page-title-description">Xác minh báo lỗi của nhân viên, xử lý tại cơ sở hoặc chuyển cho quản trị khách hàng.</p>
        </>}
        {admin && !id && <p className="page-title-description">Xem báo lỗi từ các cơ sở, xử lý nội bộ hoặc chuyển thành yêu cầu hỗ trợ cho nhà cung cấp.</p>}
      </header>
      {id ? (
        <button
          onClick={() => {
            set({});
            fail('');
          }}
        >
          ← Danh sách
        </button>
      ) : (
        <form
          className={admin ? 'site-tools site-tools--admin' : 'site-tools'} key={filter}
          onSubmit={(e) => {
            e.preventDefault();
            const q = new URLSearchParams();
            new FormData(e.currentTarget).forEach((v, k) => {
              if (v) q.set(k, String(v));
            });
            change(q.toString());
            go(1);
          }}
        >
          <label>
            Thiết bị
            <input name="q" defaultValue={applied.get('q') ?? ''} maxLength={200} placeholder="Tên, mã hoặc serial" />
          </label>
          {admin && (
            <label>
              Cơ sở
              <select name="siteId" defaultValue={applied.get('siteId') ?? ''}>
                <option value="">Tất cả</option>
                {sites.value?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Trạng thái
            <select name="displayStatus" defaultValue={applied.get('displayStatus') ?? ''}>
              <option value="">Tất cả</option>
              {Object.entries(states).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Từ ngày
            <input type="date" name="from" defaultValue={applied.get('from') ?? ''} />
          </label>
          <label>
            Đến ngày
            <input type="date" name="to" defaultValue={applied.get('to') ?? ''} />
          </label>
          <button className="ws-button">Áp dụng</button>
          <button type="reset" className="ws-button ws-button--secondary" onClick={() => { change(''); go(1); }}>Đặt lại</button>
        </form>
      )}
      {(error || list.error || detail.error || sites.error) && (
        <p role="alert">
          {error || list.error || detail.error || sites.error}{' '}
          <button
            onClick={() => {
              fail('');
              reload((v) => v + 1);
            }}
          >
            Thử lại
          </button>
        </p>
      )}
      {(detail.loading || list.loading) && <p>Đang tải…</p>}
      {list.value && (
        <>
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  {[
                    'Báo lỗi',
                    'Cơ sở',
                    'Thiết bị',
                    'Người báo',
                    'Ngày gửi',
                    'Trạng thái',
                  ].map((s) => (
                    <th key={s}>{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.value.items.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <Link to={'?id=' + i.id}>{i.title || i.reportCode}</Link>
                      {i.title && <small>{i.reportCode}</small>}
                    </td>
                    <td>{i.siteName}</td>
                    <td>{i.equipmentName}</td>
                    <td>{i.reporterName}</td>
                    <td>{new Date(i.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' })}</td>
                    <td>
                      <StatusBadge status={i.displayStatus} label={i.awaitingConfirmation ? states.AWAITING_CONFIRMATION : states[i.displayStatus]} />
                    </td>
                  </tr>
                ))}
                {!list.value.total && <tr><td colSpan={6} className="portal-issues-empty">Chưa có báo lỗi phù hợp.</td></tr>}
              </tbody>
            </table>
          </div>
          {list.value.total > 0 && <Pager page={page} total={list.value.total} set={go} />}
        </>
      )}
      {row && (
        <article>
          <StatusBadge status={row.displayStatus} label={row.awaitingConfirmation ? states.AWAITING_CONFIRMATION : states[row.displayStatus]} />
          <h2>
            {row.reportCode} · {row.title}
          </h2>
          <p>
            {row.siteName} · {row.equipmentName}
          </p>
          <small>
            {row.reporterName} ·{' '}
            {new Date(row.createdAt).toLocaleString('vi-VN')}
          </small>
          <p>{row.description}</p>
          {row.photos.map((f) => (
            <Photo
              key={f.id}
              path={reports + '/' + row.id + '/attachments/' + f.id}
            />
          ))}
          {row.siteNote && <p><b>Phản hồi của quản lý cơ sở</b><br/>{row.siteNote}</p>}
          {manager && row.displayStatus==='SITE_PENDING' && <form onSubmit={triage}>
            <label>Kết quả xác minh<select name="decision"><option value="ESCALATED">Chuyển quản trị khách hàng</option><option value="CLOSED">Đã xử lý nội bộ</option><option value="REJECTED">Từ chối báo lỗi</option></select></label>
            <label>Ghi chú xác minh<textarea required name="note" maxLength={2000}/></label>
            <div className="site-form-actions"><button disabled={busy}>Lưu kết quả</button></div>
          </form>}
          {row.reviewNote && row.reviewNote!==row.siteNote && (
            <p>
              <b>Phản hồi của quản trị viên</b>
              <br />
              {row.reviewNote}
            </p>
          )}
          {admin && row.serviceRequestId && (
            <Link to={'/portal/requests/' + row.serviceRequestId}>
              Xem {row.requestNo}
            </Link>
          )}
          {admin && row.displayStatus === 'PENDING' && (
            <form onSubmit={close}>
              <label>
                Lý do đóng nội bộ
                <textarea name="note" maxLength={2000} required />
              </label>
              <button disabled={busy}>Đóng báo lỗi</button>{' '}
              <button type="button" disabled={busy} aria-haspopup="dialog" onClick={() => request.open(row)}>
                Chuyển nhà cung cấp →
              </button>
            </form>
          )}
        </article>
      )}
    </section>
  );
}
const operationLabels = { UNKNOWN: 'Chưa ghi nhận vận hành', OPERATIONAL: 'Vận hành bình thường', DEGRADED: 'Vận hành hạn chế', NOT_OPERATIONAL: 'Không vận hành' };
function EquipmentInfo({ item }: { item: EquipmentRecord }) {
  return (
    <>
      <h2>
        {item.displayName || item.model?.name} · {item.assetCode}
      </h2>
      <p>
        {item.model?.modelCode} · Serial {item.serialNumber} ·{' '}
        {item.locationDisplay?.name || (item.locationId ? 'Chưa tải được tên vị trí' : 'Chưa gán vị trí')}
      </p>
      <p>
        Bàn giao {item.handoverDate || '—'} · Lắp đặt {item.installationDate || '—'} ·{' '}
        {item.warranty?.result === 'IN_WARRANTY'
          ? 'Còn bảo hành'
          : item.warranty?.result === 'OUT_OF_WARRANTY'
            ? 'Hết bảo hành'
            : 'Chưa có bảo hành'}{' '}
        {item.warranty?.endDate}
      </p>
      <p className="site-status">
        <StatusBadge status={item.status} label={item.pendingReceipt?"Chờ bàn giao":undefined} />
        <StatusBadge status={item.operationalStatus || 'UNKNOWN'} label={operationLabels[item.operationalStatus || 'UNKNOWN']} />
      </p>
    </>
  );
}
function ServiceVisits({ equipment }: { equipment: EquipmentRecord }) {
  const plans = useDirectory<{ name: string; date: string }[]>('maintenance', '/site-maintenance/' + equipment.id);
  const visits = useDirectory<{ scheduledStart: string; scheduledEnd?: string; completedAt?: string; status: string; result?: string; customerNote?: string }[]>(
    'workorders', '/work-orders/site-equipment/' + equipment.id);
  const results = useDirectory<{ resolvedAt: string; resolutionSummary: string; resolutionResult: string }[]>(
    'requestsLive', reports + '/site-equipment/' + equipment.id);
  const pack = equipment.maintenanceChoice;
  const time = (date: string) => new Date(date).toLocaleString('vi-VN');
  return <section>
    {equipment.technicalSpecifications && <details><summary>Thông số kỹ thuật</summary>
      {Object.entries(equipment.technicalSpecifications).map(([key, val]) =>
        <p key={key}>{key} · {typeof val === 'object' ? JSON.stringify(val) : String(val)}</p>)}
    </details>}
    <h3>Bảo trì và lịch sử dịch vụ</h3>
    {pack && <p>{[pack.packageCode, pack.name, pack.frequencyValue, pack.frequencyUnit].filter(Boolean).join(' · ') || pack.status}</p>}
    {plans.value?.map((plan, i) => <p key={i}>{plan.name} · Kỳ đến hạn {plan.date}</p>)}
    {visits.value?.map((v, i) => <p key={i}>
      {v.completedAt ? 'Hoàn thành ' + time(v.completedAt) : 'Lịch hẹn ' + time(v.scheduledStart) + (v.scheduledEnd ? ' – ' + time(v.scheduledEnd) : '')}
      {' '}<StatusBadge status={v.status} /> {[v.result, v.customerNote].filter(Boolean).join(' · ')}
    </p>)}
    {results.value?.map((r, i) => <p key={i}>{time(r.resolvedAt)} · {r.resolutionResult} · {r.resolutionSummary}</p>)}
    {[plans, visits, results].some(d => d.loading) && <p>Đang tải lịch…</p>}
    {[plans, visits, results].some(d => d.error) && <p role="alert">Một phần lịch hoặc kết quả chưa tải được.</p>}
    {[plans, visits, results].every(d => d.value?.length === 0) && <p>Chưa có lịch hoặc kết quả đã công bố.</p>}
  </section>;
}

export function SiteEquipment({ id }: { id: string }) {
  const navigate = useNavigate();
  const { profile } = useSession();
  const [params, set] = useSearchParams();
  const [revision, reload] = useState(0);
  const [error, fail] = useState('');
  const [notice, notify] = useState('');
  const [busy, wait] = useState(false);
  const report = params.has('report');
  const moving = params.has('move');
  const tree = useDirectory<Room[]>('organization', profile?.customerSiteId ? '/sites/' + profile.customerSiteId + '/locations' : null, revision);
  const rooms = roomPaths(tree.value ?? []);
  const selected = useDirectory<EquipmentRecord>(
    'assetM2',
    '/equipment/' + id,
    revision,
  );
  async function move(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const locationId = new FormData(e.currentTarget).get('locationId');
    notify('');
    wait(true);
    fail('');
    try {
      await api.assetM2('/equipment/' + id + '/location', { method: 'PATCH', body: { locationId } });
      notify('Đã cập nhật vị trí lắp đặt.');
      reload(v => v + 1);
    } catch (err) { fail(errorText(err)); }
    finally { wait(false); }
  }
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    wait(true);
    fail('');
    try {
      const files = form
        .getAll('images')
        .filter((f): f is File => f instanceof File && f.size > 0);
      if (files.length > 3 || files.some((f) => f.size > 5242880))
        throw new Error('Tối đa 3 ảnh, mỗi ảnh 5 MiB.');
      const photoIds = [];
      for (const file of files) {
        const body = new FormData();
        body.set('file', file);
        photoIds.push(
          (
            await api.requestsLive<{ id: string }>(reports + '/attachments', {
              method: 'POST',
              body,
            })
          ).id,
        );
      }
      const result = await api.requestsLive<Issue>(reports, {
        method: 'POST',
        body: {
          equipmentId: id,
          title: form.get('title'),
          description: [form.get('description'),
            form.get('contact') && 'Người liên hệ: ' + form.get('contact'),
            form.get('window') && 'Giờ tiếp cận: ' + form.get('window')].filter(Boolean).join('\n\n'),
          photoIds,
        },
      });
      window.dispatchEvent(new Event('issues-changed'));
      navigate('/portal/issues?id=' + result.id, { replace: true });
    } catch (err) {
      fail(errorText(err));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="site-work portal-issues site-devices">
      {selected.error && <p role="alert">{selected.error} <button type="button" onClick={() => reload(v => v + 1)}>Thử tải lại</button></p>}
      {selected.loading && <p>Đang tải thiết bị…</p>}
      {tree.error && <p role="alert">{tree.error}</p>}
      <button className="ws-button--secondary" disabled={busy} onClick={() => navigate('/portal/site-info#section=equipment')}>
        ← Danh sách thiết bị
      </button>
      {selected.value && (
        <article>
          <EquipmentInfo item={selected.value} />
          {!report && <>
            {selected.value.status !== 'RETIRED' && <form className="site-move-form" onSubmit={move}>
              <label>Đổi phòng lắp đặt
                <select required name="locationId" defaultValue="" disabled={busy || tree.loading} autoFocus={moving}>
                  <option value="">Chọn phòng mới</option>
                  {rooms.filter(room => room.status === 'ACTIVE' && room.type === 'ROOM' && room.id !== selected.value?.locationId)
                    .map(room => <option key={room.id} value={room.id}>{room.path}</option>)}
                </select>
              </label>
              <button disabled={busy}>Lưu vị trí</button>
              {notice && !error && <p role="status">{notice}</p>}
              {error && <p role="alert">{error}</p>}
            </form>}
            {!moving && <ServiceVisits equipment={selected.value} />}
          </>}
          {report ? (
            <form key={id} onSubmit={send}>
              <h2>Báo lỗi thiết bị</h2>
              <label>
                Tiêu đề sự cố
                <input name="title" required maxLength={200} />
              </label>
              <label>
                Mô tả sự cố
                <textarea name="description" required maxLength={9600} />
              </label>
              <label>Người liên hệ và điện thoại<input name="contact" maxLength={160} /></label>
              <label>Giờ có thể tiếp cận thiết bị<input name="window" maxLength={160} /></label>
              <div><IssueImages busy={busy} /></div>
              {error && <p role="alert">{error}</p>}
              <div className="site-form-actions">
                <button className="ws-button--secondary" type="button" disabled={busy} onClick={() => { fail(''); set({ equipment: id }); }}>Hủy</button>
                <button disabled={busy}>{busy ? 'Đang gửi…' : 'Gửi báo lỗi'}</button>
              </div>
            </form>
          ) : !moving && (
            <button
              disabled={selected.value.status === 'RETIRED'}
              onClick={() => set({ equipment: id, report: '1' })}
            >
              Báo lỗi
            </button>
          )}
        </article>
      )}
    </section>
  );
}
