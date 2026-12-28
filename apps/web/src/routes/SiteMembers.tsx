import { locationLevels, validLevel } from './location-order';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { AdminDialog, Field } from './administration-ui';
import { values, useMutation } from './administration-form';
import { PageTitle } from '../components/PageTitle';
import { errorText, useDirectory } from './registration-data';
import { IssueImages, reports } from './SiteIssues';
import { equipmentLifecycleLabel } from '../features/workspace/service-detail-data';
import type { EquipmentRecord } from '../types/domain';

const labels = {
  ACTIVE: 'Đã cấp quyền',
  REVOKED: 'Đã thu hồi',
};
type Status = keyof typeof labels;
type Site = { id: string; name: string; status: string };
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
  const [selected, select] = useState('');
  const rooms = useDirectory<Room[]>('organization', '/sites/' + siteId + '/locations', revision);
  const rows = rooms.value ?? [];
  const current = rows.find(row => row.id === selected);
  if (rooms.error) return <p role="alert">{rooms.error}</p>;
  if (!rows.length) return null;
  return <section className="admin-stack site-location-tools">
    <div className="admin-actions site-location-tools__actions">
      <select aria-label="Chỉnh sửa vị trí" value="" onChange={e => select(e.target.value)}>
        <option value="">Chỉnh sửa vị trí…</option>
        {rows.map(r => <option key={r.id} value={r.id}>{r.code ? r.code + ' · ' : ''}{r.name}</option>)}
      </select>
    </div>
    {current && <LocationEditor key={current.id} current={current} rows={rows}
      close={() => select('')} saved={() => { select(''); reload(v => v + 1); changed?.(); }} />}
  </section>;
}

function LocationEditor({ current, rows, close, saved }: {
  current: Room; rows: Room[]; close: () => void; saved: () => void;
}) {
  const { busy, run, error } = useMutation();
  const [type, setType] = useState(current.type);
  const [parentId, setParent] = useState(current.parentId ?? '');
  const children = rows.filter(row => row.parentId === current.id);
  const parents = rows.filter(row => row.id !== current.id &&
    (row.status === 'ACTIVE' || row.id === current.parentId) && validLevel(type, row.type));
  const validParent = !parentId || parents.some(row => row.id === parentId);
  const canUse = (key: string) => children.every(child => validLevel(child.type, key));
  return <AdminDialog title="Chỉnh sửa vị trí" busy={busy} close={close}>
    <form className="admin-stack" onSubmit={event => {
      event.preventDefault();
      if (!validParent || !canUse(type)) return;
      const { name, code, status } = values(event);
      void run(async () => {
        await api.organization('/locations/' + current.id, {
          method: 'PATCH',
          body: { name, type, code, parentId: parentId || null, status },
        });
        saved();
      });
    }}>
      <Field label="Mã vị trí" name="code" value={current.code} required max={50} />
      <Field label="Tên vị trí" name="name" value={current.name} required max={150} />
      <label>Loại vị trí<select name="type" value={type} onChange={e => setType(e.target.value)}>
        {locationLevels.map(([key, label]) =>
          <option key={key} value={key} disabled={!canUse(key)}>{label}</option>)}
      </select></label>
      <label>Vị trí cấp trên<select name="parentId" value={validParent ? parentId : 'invalid'}
        onChange={e => setParent(e.target.value)}>
        {!validParent && <option value="invalid" disabled>Chọn lại vị trí cấp trên</option>}
        <option value="">Trực thuộc chi nhánh</option>
        {parents.map(r => <option key={r.id} value={r.id}>{r.code ? r.code + ' · ' : ''}{r.name}</option>)}
      </select></label>
      <label>Trạng thái<select name="status" defaultValue={current.status}>
        <option value="ACTIVE">Hoạt động</option><option value="INACTIVE">Ngừng hoạt động</option>
      </select></label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy || !validParent || !canUse(type)} className="ws-button ws-button--primary">Lưu vị trí</button>
    </form>
  </AdminDialog>;
}

export function MemberEquipment() {
  const data = useDirectory<{
    sites: { site: Site; customerSiteId: string; status: Status }[];
    items: Device[];
  }>('assetM2', '/qr/member/equipment/list');
  return (
    <section className="site-work">
      <PageTitle title="Thiết bị của chi nhánh" />
      <article>
        <h2>Báo sự cố bằng mã QR</h2>
        <p>
          Dùng camera điện thoại quét mã trên thiết bị. Nếu chưa có quyền tại chi nhánh, hãy liên hệ quản lý chi nhánh hoặc quản trị viên doanh nghiệp.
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
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const data = useDirectory<Scan>('assetM2', '/qr/member/' + encodeURIComponent(token));
  const item = data.value;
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
              {item.status === 'RETIRED' ? (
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
                    {busy ? 'Đang gửi…' : item.hasManager ? 'Gửi báo lỗi cho quản lý chi nhánh' : 'Gửi báo lỗi cho quản trị khách hàng'}
                  </button>
                </form>
              )}
            </>
          ) : (
            <>
              <h2>Bạn chưa có quyền tại chi nhánh này</h2>
              <p>Liên hệ quản trị viên doanh nghiệp để được mời hoặc cấp quyền. Sau khi có quyền, hãy quét lại mã QR trên thiết bị.</p>
            </>
          )}
        </article>
      )}
      <Link to="/portal/issues">Báo lỗi của tôi</Link>
    </section>
  );
}
