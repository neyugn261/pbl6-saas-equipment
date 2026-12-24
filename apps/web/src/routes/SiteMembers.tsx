import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useSession } from '../auth/session';
import { AdminDialog, Field } from './administration-ui';
import { values, useMutation } from './administration-form';
import { PageTitle } from '../components/PageTitle';
import { errorText, useDirectory } from './registration-data';
import { IssueImages, reports } from './SiteIssues';
import { equipmentLifecycleLabel } from '../features/workspace/service-detail-data';
import type { EquipmentRecord } from '../types/domain';

const labels = {
  PENDING: 'Chờ duyệt',
  ACTIVE: 'Đang tham gia',
  REJECTED: 'Đã từ chối',
  REVOKED: 'Đã thu hồi',
};
type Status = keyof typeof labels;
type Site = { id: string; name: string };
type Member = { id: string; fullName: string; status: Status };
type Device = Pick<
  EquipmentRecord,
  | 'id'
  | 'customerSiteId'
  | 'assetCode'
  | 'serialNumber'
  | 'status'
  | 'pendingReceipt'
  | 'displayName'
  | 'model'
>;

type Room = { id: string; name: string; code: string | null; type: string; parentId: string | null; status: string };
export function SiteLocations({ siteId, changed }: { siteId: string; changed?: () => void }) {
  const [revision, reload] = useState(0);
  const [edit, select] = useState<Room | 'new' | null>(null);
  const rooms = useDirectory<Room[]>('organization', '/sites/' + siteId + '/locations', revision);
  const { busy, run, error } = useMutation();
  const current = edit === 'new' ? null : edit;
  return <section className="admin-stack">
    <div className="admin-actions">
      <button type="button" className="ws-button ws-button--secondary" onClick={() => select('new')}>Thêm vị trí</button>
      {rooms.value && rooms.value.length > 0 && <select aria-label="Chỉnh sửa vị trí" value="" onChange={e => select(rooms.value?.find(r => r.id === e.target.value) ?? null)}>
        <option value="">Chỉnh sửa vị trí…</option>
        {rooms.value.map(r => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
      </select>}
    </div>
    {rooms.error && <p role="alert">{rooms.error}</p>}
    {edit && <AdminDialog title={current ? 'Chỉnh sửa vị trí' : 'Thêm vị trí'} busy={busy} close={() => select(null)}>
      <form className="admin-stack" onSubmit={event => {
        event.preventDefault();
        const { name, type, parentId, code, status } = values(event);
        void run(async () => {
          await api.organization(current ? '/locations/' + current.id : '/sites/' + siteId + '/locations', {
            method: current ? 'PATCH' : 'POST',
            body: { name, type, code, parentId: parentId || null, ...(current ? { status } : {}) },
          });
          select(null); reload(v => v + 1); changed?.();
        });
      }}>
        <Field label="Mã vị trí" name="code" value={current?.code} required max={50} />
        <Field label="Tên vị trí" name="name" value={current?.name} required max={150} />
        <label>Loại vị trí<select name="type" defaultValue={current?.type ?? 'ROOM'}>
          <option value="BUILDING">Tòa nhà</option><option value="FLOOR">Tầng</option>
          <option value="AREA">Khu vực</option><option value="ROOM">Phòng</option>
        </select></label>
        <label>Vị trí cấp trên<select name="parentId" defaultValue={current?.parentId ?? ''}>
          <option value="">Cấp cao nhất</option>
          {rooms.value?.filter(r => r.id !== current?.id && (r.status === 'ACTIVE' || r.id === current?.parentId))
            .map(r => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
        </select></label>
        {current && <label>Trạng thái<select name="status" defaultValue={current.status}>
          <option value="ACTIVE">Hoạt động</option><option value="INACTIVE">Ngừng hoạt động</option>
        </select></label>}
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy} className="ws-button ws-button--primary">Lưu vị trí</button>
      </form>
    </AdminDialog>}
  </section>;
}

export function MemberManagement() {
  const { profile } = useSession();
  const [selection, select] = useState('');
  const [revision, reload] = useState(0);
  const [error, fail] = useState('');
  const [busy, wait] = useState(false);
  const sites = useDirectory<Site[]>(
    'organization',
    profile?.roles.includes('CUSTOMER_ADMIN')
      ? '/customers/' + profile.customerId + '/branch-directory'
      : null,
  );
  const site = profile?.customerSiteId || selection || sites.value?.[0]?.id;
  const base = '/site-members/' + site;
  const members = useDirectory<Member[]>('organization', site ? base : null, revision);
  async function update(path: string, body: Record<string, string>) {
    if (!site || busy) return;
    fail('');
    wait(true);
    try {
      await api.organization(base + path, { method: 'POST', body });
      reload((v) => v + 1);
    } catch (e) {
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="site-work">
      <PageTitle title="Thành viên cơ sở" />
      {profile?.customerSiteId && <SiteLocations key={profile.customerSiteId} siteId={profile.customerSiteId} />}
      <article>
        {sites.value && (
          <label>
            Cơ sở
            <select
              value={site}
              disabled={busy}
              onChange={(e) => {
                select(e.target.value);
                fail('');
              }}
            >
              {sites.value.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <p>
          Thêm tài khoản khách hàng đã kích hoạt trong doanh nghiệp hoặc duyệt yêu cầu từ mã QR.
        </p>
        <form
          key={site}
          onSubmit={(e) => {
            e.preventDefault();
            void update('/add', {
              email: String(new FormData(e.currentTarget).get('email')).trim(),
            });
          }}
        >
          <label>
            Email thành viên
            <input type="email" name="email" required maxLength={255} />
          </label>
          <button disabled={busy || !site}>Cấp quyền tại cơ sở</button>
        </form>
      </article>
      {(error || sites.error || members.error) && (
        <p role="alert">{error || sites.error || members.error}</p>
      )}
      {members.loading && <p>Đang tải thành viên…</p>}
      {members.value?.length === 0 && <p>Chưa có thành viên hoặc yêu cầu tham gia.</p>}
      {members.value?.map((m) => (
        <article key={m.id}>
          <h2>{m.fullName}</h2>
          <p>{labels[m.status]}</p>
          {m.status === 'PENDING' && (
            <>
              <button
                disabled={busy}
                onClick={() => update('/' + m.id + '/decision', { status: 'ACTIVE' })}
              >
                Duyệt
              </button>{' '}
              <button
                disabled={busy}
                onClick={() => update('/' + m.id + '/decision', { status: 'REJECTED' })}
              >
                Từ chối
              </button>
            </>
          )}
          {m.status === 'ACTIVE' && (
            <button
              disabled={busy}
              onClick={() =>
                window.confirm('Thu hồi quyền tại cơ sở của ' + m.fullName + '?') &&
                update('/' + m.id + '/decision', { status: 'REVOKED' })
              }
            >
              Thu hồi quyền
            </button>
          )}
        </article>
      ))}
    </section>
  );
}

export function MemberEquipment() {
  const data = useDirectory<{
    sites: { site: Site; customerSiteId: string; status: Status }[];
    items: Device[];
  }>('assetM2', '/qr/member/equipment/list');
  return (
    <section className="site-work">
      <PageTitle title="Thiết bị của cơ sở" />
      <article>
        <h2>Báo sự cố bằng mã QR</h2>
        <p>
          Dùng camera điện thoại quét mã trên thiết bị. Nếu chưa là thành viên, bạn có thể gửi yêu
          cầu tham gia ngay trên trang thiết bị.
        </p>
        <Link to="/portal/issues">Theo dõi báo lỗi của tôi →</Link>
      </article>
      {data.loading && <p>Đang tải thiết bị…</p>}
      {data.error && <p role="alert">{data.error}</p>}
      {data.value?.sites.map((s) => (
        <article key={s.customerSiteId}>
          <h2>
            {s.site.name} · {labels[s.status]}
          </h2>
          {data.value?.items
            .filter((d) => d.customerSiteId === s.customerSiteId)
            .map((d) => (
              <details key={d.id}>
                <summary>
                  {d.displayName || d.model?.name} · {d.assetCode}
                </summary>
                <p>
                  Serial {d.serialNumber} ·{' '}
                  {d.pendingReceipt ? 'Chờ bàn giao' : equipmentLifecycleLabel(d.status)}
                </p>
              </details>
            ))}
        </article>
      ))}
    </section>
  );
}

type Scan = Device & {
  hasManager: boolean;
  membership: Status | 'NONE';
  equipmentName: string;
  siteName: string;
};
export function MemberQr({ token }: { token: string }) {
  const navigate = useNavigate();
  const [revision, reload] = useState(0);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const data = useDirectory<Scan>('assetM2', '/qr/member/' + encodeURIComponent(token), revision);
  const item = data.value;
  async function join() {
    if (!item || busy) return;
    wait(true);
    fail('');
    try {
      await api.organization('/site-members/' + item.customerSiteId + '/join', { method: 'POST' });
      reload((v) => v + 1);
    } catch (e) {
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!item || busy || item.membership !== 'ACTIVE') return;
    const form = new FormData(e.currentTarget);
    wait(true);
    fail('');
    try {
      const files = form.getAll('images').filter((f): f is File => f instanceof File && f.size > 0);
      if (
        files.length > 3 ||
        files.some((f) => f.size > 5242880 || !['image/jpeg', 'image/png'].includes(f.type))
      )
        throw new Error('Tối đa 3 ảnh JPEG hoặc PNG, mỗi ảnh tối đa 5 MiB.');
      const photoIds: string[] = [];
      for (const file of files) {
        const body = new FormData();
        body.set('file', file);
        body.set('qrToken', token);
        photoIds.push(
          (
            await api.requestsLive<{ id: string }>(reports + '/attachments', {
              method: 'POST',
              body,
            })
          ).id,
        );
      }
      const result = await api.requestsLive<{ id: string }>(reports, {
        method: 'POST',
        body: {
          equipmentId: item.id,
          qrToken: token,
          title: form.get('title'),
          description: form.get('description'),
          photoIds,
        },
      });
      navigate('/portal/issues?id=' + result.id, { replace: true });
    } catch (e) {
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="site-work">
      <PageTitle title="Báo lỗi thiết bị" />
      {data.loading && <p>Đang kiểm tra mã QR…</p>}
      {(data.error || error) && <p role="alert">{data.error || error}</p>}
      {item && (
        <article>
          {item.membership === 'ACTIVE' ? (
            <>
              <h2>
                {item.equipmentName} · {item.assetCode}
              </h2>
              <p>
                {item.siteName} · Serial {item.serialNumber}
              </p>
              {!item.hasManager ? (
                <p>Cơ sở chưa có quản lý tiếp nhận. Vui lòng liên hệ quản trị khách hàng.</p>
              ) : item.status === 'RETIRED' ? (
                <p>Thiết bị đã ngừng sử dụng.</p>
              ) : (
                <form onSubmit={send}>
                  <label>
                    Sự cố
                    <input
                      required
                      name="title"
                      maxLength={200}
                      placeholder="Ví dụ: Máy không khởi động"
                    />
                  </label>
                  <label>
                    Mô tả
                    <textarea
                      required
                      name="description"
                      maxLength={10000}
                      placeholder="Hiện tượng và thời điểm phát hiện"
                    />
                  </label>
                  <IssueImages busy={busy} />
                  <button disabled={busy}>
                    {busy ? 'Đang gửi…' : 'Gửi báo lỗi cho quản lý cơ sở'}
                  </button>
                </form>
              )}
            </>
          ) : item.membership === 'NONE' ? (
            <>
              <h2>Bạn chưa thuộc cơ sở này</h2>
              <p>Quản lý cơ sở cần duyệt trước khi bạn có thể gửi báo lỗi.</p>
              <button disabled={busy} onClick={join}>
                Yêu cầu tham gia cơ sở
              </button>
            </>
          ) : (
            <p>
              Quyền thành viên · {labels[item.membership]}. Liên hệ quản lý cơ sở để được hỗ trợ.
            </p>
          )}
        </article>
      )}
      <Link to="/portal/issues">Báo lỗi của tôi</Link>
    </section>
  );
}
