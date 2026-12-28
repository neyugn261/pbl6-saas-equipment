import { useEffect, useState, type FormEvent } from 'react';
import { UserPlus, UserCog } from 'lucide-react';
import { api, ApiError } from '../api/client';
import { useDirectory, errorText } from './registration-data';
import { StatusBadge } from '../components/Badges';
import { AccountIdentity, AdminDialog, Field } from './administration-ui';
import './site-issues.css';

type Site = { id: string; name: string; code?: string; status: string };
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
  return 'Kiểm tra lại họ tên, email và chi nhánh được chọn.';
}

type InviteSite = Site & { manager?: Assignment['manager'] };

export function ManagerInviteDialog({ sites, close, changed, personnel, initial }: {
  personnel?: { id: string; fullName: string; email: string }[];
  initial?: string;
  sites: Site[]; close: () => void; changed: () => void;
}) {
  const [available, setAvailable] = useState<InviteSite[] | null>(null);
  const [selected, choose] = useState(initial ?? '');
  const allowReplacement = !!personnel;
  const current = available?.find(s => s.id === selected)?.manager;
  const previous = personnel?.find(u => u.id === current?.userId);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState<{ id: string; site: InviteSite } | null>(null);
  const [request, remember] = useState<{ signature: string; key: string }>();
  useEffect(() => {
    let live = true;
    const active = sites.filter(site => site.status === 'ACTIVE');
    void Promise.all(active.map(site => api.organization<Assignment>(pathFor(site.id))))
      .then(rows => {
        if (!live) return;
        const options = active.flatMap((site, i) => rows[i].status === 'ACTIVE' && (allowReplacement || !rows[i].manager)
          ? [{ ...site, manager: rows[i].manager }] : []);
        setAvailable(options);
        if (options.length === 1) choose(options[0].id);
      }).catch(err => { if (live) fail(errorText(err)); });
    return () => { live = false; };
  }, [sites, allowReplacement]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const site = pending?.site ?? available?.find(item => item.id === data.get('customerSiteId'));
    if (!site) return;
    const expected = site.manager ? { expectedUserId: site.manager.userId, revision: site.manager.revision } : {};
    if (!pending && site.manager && (site.id !== selected || data.get('replace') !== 'yes')) return;
    wait(true);
    fail('');
    try {
      if (pending) {
        await api.organization(pathFor(site.id), { method: 'PUT', body: { userId: pending.id, ...expected } });
      } else {
        const fullName = String(data.get('fullName') ?? '').trim();
        if (!fullName) throw new Error('Vui lòng nhập họ tên.');
        const fields = { ...expected, fullName, email: String(data.get('email') ?? '').trim().toLowerCase(),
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
  return <AdminDialog title={allowReplacement ? 'Gán quản lý' : 'Mời quản lý'} busy={busy} close={close}>
    <form className="live-form admin-form" onSubmit={submit}>
      {error && <p role="alert" className="m1-error">{error}</p>}
      {notice ? <p role="status" className="admin-dialog-context">{notice}</p>
        : pending ? <p role="status">Lời mời đã được tạo nhưng chưa gán được {pending.site.name}. Thử lại để hoàn tất phân công mà không gửi thêm email.</p>
        : !available ? !error && <p role="status">Đang kiểm tra chi nhánh…</p>
        : !ready ? <p>{allowReplacement ? 'Không có chi nhánh đang hoạt động.' : 'Không có chi nhánh đang hoạt động còn trống.'}</p>
        : <fieldset className="ws-form-grid" disabled={busy}>
          <label style={{gridColumn: '1 / -1'}}><span>Chi nhánh phụ trách <span className="admin-required" aria-hidden="true">*</span></span>
            <select name="customerSiteId" required value={selected} onChange={event => choose(event.target.value)}>
              <option value="" disabled>Chọn chi nhánh</option>
              {available.map(site => <option key={site.id} value={site.id}>{site.name}{site.code && ' · ' + site.code}{site.manager && ' · Đã có quản lý'}</option>)}
            </select>
          </label>
          {current && <div key={current.userId} className="manager-replace-warning">
            <strong>Quản lý hiện tại · {previous ? previous.fullName + ' · ' + previous.email : 'Danh sách đã thay đổi'}</strong>
            <p>Khi gán thành công, người cũ sẽ rời chi nhánh và mất quyền truy cập ngay. Người mới cần kích hoạt tài khoản qua email.</p>
            <label><input type="checkbox" name="replace" value="yes" required disabled={!previous}/> Tôi xác nhận thay quản lý hiện tại</label>
          </div>}
          <Field name="fullName" label="Họ tên" required max={150} />
          <Field name="email" label="Email nhận lời mời" type="email" required max={255} />
          <Field name="phone" label="Số điện thoại" type="tel" max={30} />
        </fieldset>}
      <div className="ws-form-actions admin-form-actions">
        <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={close}>
          {notice || pending || !ready ? 'Đóng' : 'Hủy'}
        </button>
        {!notice && (ready || pending) && <button className="ws-button ws-button--primary" disabled={busy || (!!current && !previous && !pending)} type="submit">
          {busy ? 'Đang xử lý…' : pending ? 'Thử gán lại' : current ? 'Mời và thay quản lý' : 'Gửi lời mời'}
        </button>}
      </div>
    </form>
  </AdminDialog>;
}

export function SiteAccounts({ site, detail = false, manage, revision = 0, changed }: {
  revision?: number; changed?: () => void;
  site: Site; detail?: boolean;
  manage?: { userId: string; close: () => void; replace: () => void };
}) {
  const [rev, reload] = useState(0);
  const [mode, select] = useState<'view' | 'assign' | 'lock' | 'invite' | null>(manage ? 'view' : null);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const current = useDirectory<Assignment>('organization', pathFor(site.id), rev + revision);
  const users = useDirectory<Manager[]>('identity', '/site-managers', rev + revision);
  const link = current.value?.manager;
  const account = users.value?.find(user => user.id === link?.userId);
  const options = users.value?.filter(user => ['ACTIVE', 'INVITED'].includes(user.status) &&
    user.customerLink?.status !== 'ACTIVE' && user.id !== link?.userId) ?? [];
  function close() { if (manage) return manage.close(); select(null); fail(''); reload(v => v + 1); }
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
      else if (mode === 'lock' && link)
        await api.identity('/site-managers/' + link.userId + '/lock', { method: 'POST' });
      changed?.();
      close();
    } catch (err) { fail(errorText(err)); } finally { wait(false); }
  }
  if (manage && (current.error || users.error || current.loading || users.loading || link?.userId !== manage.userId))
    return <AdminDialog title={'Quản lý · ' + site.name} close={manage.close}>
      <p role="status">{current.error || users.error || (current.loading || users.loading ? 'Đang tải…' : 'Phân công đã thay đổi. Hãy mở lại danh sách.')}</p>
    </AdminDialog>;
  if (current.error || users.error) return <button type="button" className="ws-button ws-button--secondary" onClick={close}>Tải lại quản lý</button>;
  if (current.loading || users.loading) return <span role="status">Đang tải…</span>;
  const active = site.status === 'ACTIVE';
  return <>
    {!manage && <>
    {detail && <span className="portal-manager-avatar" aria-hidden="true">
      {account?.fullName.trim().split(/\s+/).slice(-2).map(part => part[0]).join('').toUpperCase() || <UserCog size={20} />}
    </span>}
    <span className="portal-manager-identity">
      {detail && <small>Quản lý chi nhánh</small>}
      <span className="portal-manager-name">{link ? account?.fullName || 'Đang đồng bộ' : 'Chưa phân công'}</span>
      {detail && account && <span className="portal-manager-email">{account.email}</span>}
    </span>
    {account?.status === 'INVITED' && <small>Chờ kích hoạt</small>}
    {account?.status === 'SUSPENDED' && <small>Đã khóa</small>}
    {active && detail && <div className="portal-manager-actions">
      {link ? <button type="button" className="ws-button ws-button--secondary" onClick={() => select('view')}>
        <UserCog size={16} aria-hidden="true" /> Xem phân công
      </button> : <>
        {options.length > 0 && <button type="button" className="ws-button ws-button--secondary" onClick={() => select('assign')}>Chọn người có sẵn</button>}
        <button type="button" className="ws-button ws-button--primary" onClick={() => select('invite')}><UserPlus size={16} aria-hidden="true" /> Gán quản lý</button>
      </>}
    </div>}
    </>}
    {mode === 'invite' ? <ManagerInviteDialog sites={[site]} initial={site.id} personnel={link ? (account ? [account] : []) : undefined}
      close={close} changed={() => changed?.()} />
      : mode && <AdminDialog title={'Quản lý · ' + site.name} className="personnel-dialog" close={close} busy={busy}>
        {account && <div className="admin-user-summary">
          <AccountIdentity name={account.fullName} email={account.email} />
          <StatusBadge status={account.status} />
        </div>}
        {mode === 'view' ? <>
          {(manage || detail || options.length > 0) && <div className="personnel-action">
            <div><h3>Thay quản lý</h3><p>Người hiện tại sẽ rời chi nhánh khi gán người mới thành công.</p></div>
            <div className="personnel-buttons">
              {(manage || detail) && <button className="ws-button ws-button--primary" type="button" onClick={manage?.replace ?? (() => select('invite'))}>Mời và thay quản lý</button>}
              {options.length > 0 && <button className="ws-button ws-button--secondary" type="button" onClick={() => select('assign')}>Chọn người có sẵn</button>}
            </div>
          </div>}
          {account?.status === 'ACTIVE' && <div className="personnel-action">
            <div><h3>Trạng thái tài khoản</h3><p>Khóa sẽ chặn đăng nhập và kết thúc các phiên hiện có.</p></div>
            <button className="ws-button ws-button--secondary" type="button" onClick={() => select('lock')}>Khóa tài khoản</button>
          </div>}
        </> : <form className="live-form admin-form" onSubmit={submit}>
          {error && <p role="alert">{error}</p>}
          {mode === 'assign' && <label>Quản lý chưa phân công
            <select required name="userId" defaultValue="">
              <option value="" disabled>Chọn quản lý</option>
              {options.map(o => <option key={o.id} value={o.id}>{o.fullName} · {o.email}</option>)}
            </select>
          </label>}
          {mode === 'lock' && <p>Khóa tài khoản và kết thúc các phiên đăng nhập của quản lý này?</p>}
          <div className="ws-form-actions admin-form-actions">
            <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={close}>Hủy</button>
            <button className="ws-button ws-button--primary" type="submit" disabled={busy}>
              {mode === 'lock' ? 'Khóa tài khoản' : 'Xác nhận'}
            </button>
          </div>
        </form>}
      </AdminDialog>}
  </>;
}
