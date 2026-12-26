import { useEffect, useState, type FormEvent } from 'react';
import { UserPlus, UserCog } from 'lucide-react';
import { api, ApiError } from '../api/client';
import { useDirectory, errorText } from './registration-data';
import { AdminDialog, Field } from './administration-ui';
import './site-issues.css';

type Site = { id: string; name: string; code: string; status: string };
type Manager = {
  id: string; fullName: string; email: string; status: string;
  customerLink?: { status: string; customerSiteId: string };
};
type Assignment = { status: string; manager: { userId: string; revision: number } | null };
const pathFor = (id: string) => '/sites/' + id + '/manager';

function inviteError(err: unknown) {
  if (!(err instanceof ApiError) || err.code !== 'VALIDATION_FAILED') return errorText(err);
  const details = Array.isArray(err.details) ? err.details.join(' ') : '';
  if (details.includes('email')) return 'Email nhận lời mời không hợp lệ.';
  if (details.includes('phone')) return 'Số điện thoại dài tối đa 30 ký tự.';
  return 'Kiểm tra lại họ tên, email và cơ sở được chọn.';
}

export function ManagerInviteDialog({ sites, close, changed }: {
  sites: Site[]; close: () => void; changed: () => void;
}) {
  const [available, setAvailable] = useState<Site[] | null>(null);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState<{ id: string; site: Site } | null>(null);
  const [request, remember] = useState<{ signature: string; key: string }>();
  useEffect(() => {
    let live = true;
    const active = sites.filter(site => site.status === 'ACTIVE');
    void Promise.all(active.map(site => api.organization<Assignment>(pathFor(site.id))))
      .then(rows => {
        if (live) setAvailable(active.filter((_, i) => rows[i].status === 'ACTIVE' && !rows[i].manager));
      }).catch(err => { if (live) fail(errorText(err)); });
    return () => { live = false; };
  }, [sites]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const site = pending?.site ?? available?.find(item => item.id === data.get('customerSiteId'));
    if (!site) return;
    wait(true);
    fail('');
    try {
      if (pending) {
        await api.organization(pathFor(site.id), { method: 'PUT', body: { userId: pending.id } });
      } else {
        const fullName = String(data.get('fullName') ?? '').trim();
        if (!fullName) throw new Error('Vui lòng nhập họ tên.');
        const fields = { fullName, email: String(data.get('email') ?? '').trim().toLowerCase(),
          phone: String(data.get('phone') ?? '').trim() || undefined, customerSiteId: site.id };
        const signature = JSON.stringify(fields);
        const key = request?.signature === signature ? request.key : crypto.randomUUID();
        remember({ signature, key });
        const result = await api.identity<Manager & { assignment: 'SYNCING' | 'PENDING' }>('/site-managers', {
          method: 'POST', body: { ...fields, provisionKey: key },
        });
        if (result.assignment === 'PENDING') {
          setPending({ id: result.id, site });
          changed();
          return;
        }
      }
      setNotice('Đã ghi nhận lời mời và gán quản lý cho ' + site.name + '. Người nhận tự đặt mật khẩu qua email kích hoạt.');
      changed();
    } catch (err) {
      fail(inviteError(err));
    } finally {
      wait(false);
    }
  }
  const ready = Boolean(available?.length);
  return <AdminDialog title="Mời quản lý" busy={busy} close={close}>
    <form className="live-form admin-form" onSubmit={submit}>
      {error && <p role="alert" className="m1-error">{error}</p>}
      {notice ? <p role="status" className="admin-dialog-context">{notice}</p>
        : pending ? <p role="status">Lời mời đã được tạo nhưng chưa gán được {pending.site.name}. Thử lại để hoàn tất phân công mà không gửi thêm email.</p>
        : !available ? !error && <p role="status">Đang kiểm tra cơ sở…</p>
        : !ready ? <p>Không có cơ sở đang hoạt động còn trống. Hãy thêm cơ sở hoặc thu hồi phân công hiện tại trước khi mời người mới.</p>
        : <fieldset className="ws-form-grid" disabled={busy}>
          <Field name="fullName" label="Họ tên" required max={150} />
          <Field name="email" label="Email nhận lời mời" type="email" required max={255} />
          <Field name="phone" label="Số điện thoại" type="tel" max={30} />
          <label><span>Cơ sở phụ trách <span className="admin-required" aria-hidden="true">*</span></span>
            <select name="customerSiteId" required defaultValue={available.length === 1 ? available[0].id : ''}>
              <option value="" disabled>Chọn cơ sở</option>
              {available.map(site => <option key={site.id} value={site.id}>{site.name} · {site.code}</option>)}
            </select>
          </label>
        </fieldset>}
      <div className="ws-form-actions admin-form-actions">
        <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={close}>
          {notice || pending || !ready ? 'Đóng' : 'Hủy'}
        </button>
        {!notice && (ready || pending) && <button className="ws-button ws-button--primary" disabled={busy} type="submit">
          {busy ? 'Đang xử lý…' : pending ? 'Thử gán lại' : 'Gửi lời mời'}
        </button>}
      </div>
    </form>
  </AdminDialog>;
}

export function SiteAccounts({ site, detail = false }: { site: Site; detail?: boolean }) {
  const [rev, reload] = useState(0);
  const [mode, select] = useState<'view' | 'assign' | 'revoke' | 'lock' | 'invite' | null>(null);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const current = useDirectory<Assignment>('organization', pathFor(site.id), rev);
  const users = useDirectory<Manager[]>('identity', '/site-managers', rev);
  const link = current.value?.manager;
  const account = users.value?.find(user => user.id === link?.userId);
  const options = users.value?.filter(user => ['ACTIVE', 'INVITED'].includes(user.status) &&
    user.customerLink?.status !== 'ACTIVE' && user.id !== link?.userId) ?? [];
  function close() { select(null); fail(''); reload(v => v + 1); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const expected = link ? { expectedUserId: link.userId, revision: link.revision } : {};
    wait(true);
    fail('');
    try {
      if (mode === 'assign') await api.organization(pathFor(site.id), {
        method: 'PUT', body: { ...expected, userId: data.get('userId') },
      });
      else if (mode === 'revoke' && link)
        await api.organization(pathFor(site.id), { method: 'DELETE', body: expected });
      else if (mode === 'lock' && link)
        await api.identity('/site-managers/' + link.userId + '/lock', { method: 'POST' });
      close();
    } catch (err) { fail(errorText(err)); } finally { wait(false); }
  }
  if (current.error || users.error) return <button type="button" className="ws-button ws-button--secondary" onClick={close}>Tải lại quản lý</button>;
  if (current.loading || users.loading) return <span role="status">Đang tải…</span>;
  const active = site.status === 'ACTIVE';
  return <>
    {detail && <span className="portal-manager-avatar" aria-hidden="true">
      {account?.fullName.trim().split(/\s+/).slice(-2).map(part => part[0]).join('').toUpperCase() || <UserCog size={20} />}
    </span>}
    <span className="portal-manager-identity">
      {detail && <small>Quản lý cơ sở</small>}
      <span className="portal-manager-name">{link ? account?.fullName || 'Đang đồng bộ' : 'Chưa phân công'}</span>
      {detail && account && <span className="portal-manager-email">{account.email}</span>}
    </span>
    {account?.status === 'INVITED' && <small>Chờ kích hoạt</small>}
    {account?.status === 'SUSPENDED' && <small>Đã khóa</small>}
    {active && detail && <div className="portal-manager-actions">
      {link ? <button type="button" className="ws-button ws-button--secondary" onClick={() => select('view')}>
        <UserCog size={16} aria-hidden="true" /> Xem / Thay đổi
      </button> : <>
        {options.length > 0 && <button type="button" className="ws-button ws-button--secondary" onClick={() => select('assign')}>Gán quản lý có sẵn</button>}
        <button type="button" className="ws-button ws-button--primary" onClick={() => select('invite')}><UserPlus size={16} aria-hidden="true" /> Mời quản lý</button>
      </>}
    </div>}
    {mode === 'invite' ? <ManagerInviteDialog sites={[site]} close={close} changed={close} />
      : mode && <AdminDialog title={'Quản lý · ' + site.name} close={close} busy={busy}>
        <form className="live-form admin-form" onSubmit={submit}>
          {error && <p role="alert">{error}</p>}
          {account && <p>{account.fullName} · {account.email}</p>}
          {mode === 'assign' && <label>Quản lý chưa phân công
            <select required name="userId" defaultValue="">
              <option value="" disabled>Chọn quản lý</option>
              {options.map(o => <option key={o.id} value={o.id}>{o.fullName} · {o.email}</option>)}
            </select>
          </label>}
          {mode === 'lock' && <p>Khóa tài khoản và kết thúc các phiên đăng nhập của quản lý này?</p>}
          {mode === 'revoke' && <p>Thu hồi quyền quản lý cơ sở này?</p>}
          <div className="ws-form-actions admin-form-actions">
            <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={close}>Đóng</button>
            {mode === 'view' ? <>
              {account?.status === 'ACTIVE' && <button className="ws-button" type="button" onClick={() => select('lock')}>Khóa</button>}
              <button className="ws-button" type="button" onClick={() => select('revoke')}>Thu hồi phân công</button>
              {options.length > 0 && <button className="ws-button" type="button" onClick={() => select('assign')}>Thay quản lý</button>}
            </> : <button className="ws-button ws-button--primary" type="submit" disabled={busy}>Xác nhận</button>}
          </div>
        </form>
      </AdminDialog>}
  </>;
}
