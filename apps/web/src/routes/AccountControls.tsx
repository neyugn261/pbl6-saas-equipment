import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useSession } from '../auth/session';
import { useDirectory } from './registration-data';
import { useMutation } from './administration-form';
import { Feedback } from './administration-ui';
import './identity.css';

export function AccountControls({
  phone,
  reload,
}: {
  phone: string | null;
  reload: () => void;
}) {
  const { profile, clear } = useSession();
  const navigate = useNavigate();
  const [edit, setEdit] = useState(false);
  const action = useMutation();
  const staff = profile?.userType === 'TENANT_STAFF';
  const platform = profile?.userType === 'PLATFORM_STAFF';
  const admin = profile?.roles.includes('CUSTOMER_ADMIN');
  const manager = profile?.roles.includes('CUSTOMER_SITE_MANAGER');
  const company = useDirectory<{ name: string }>(
    'organization',
    staff
      ? '/staff/me/company'
      : profile?.customerId
        ? admin
          ? '/customers/' + profile.customerId
          : '/site-members/company'
        : null,
  );
  const primary = useDirectory<{ branch: { name: string } | null }>(
    'organization',
    staff ? '/branches/me/primary' : null,
  );
  const directory = useDirectory<{ sites: { name: string }[] }>(
    'organization',
    manager ? '/site-members/directory' : null,
  );
  const membership = useDirectory<{
    sites: { status: string; site: { name: string } }[];
  }>(
    'organization',
    profile?.roles.includes('CUSTOMER_USER') && !manager && !admin
      ? '/site-members/self'
      : null,
  );
  const sites = manager
    ? directory.value?.sites.map((s) => s.name)
    : membership.value?.sites
        .filter((s) => s.status === 'ACTIVE')
        .map((s) => s.site.name);
  return (
    <section className="id-controls" aria-label="Thiết lập tài khoản">
      <div className="id-context">
        <div>
          <small>Đơn vị</small>
          <strong>
            {platform
              ? 'Servio'
              : (company.value?.name ??
                (company.loading ? 'Đang tải…' : 'Chưa lấy được thông tin'))}
          </strong>
        </div>
        {!platform && (
          <div>
            <small>{staff ? 'Chi nhánh chính' : 'Cơ sở phụ trách'}</small>
            <strong>
              {staff
                ? primary.value
                  ? (primary.value.branch?.name ?? 'Chưa gán')
                  : '—'
                : admin
                  ? 'Toàn doanh nghiệp'
                  : sites
                    ? sites.join(', ') || 'Chưa gán'
                    : '—'}
            </strong>
          </div>
        )}
      </div>
      <div className="id-buttons">
        {!edit && (
          <button
            type="button"
            className="ws-button ws-button--secondary"
            disabled={action.busy}
            onClick={() => setEdit(true)}
          >
            Sửa số điện thoại
          </button>
        )}
        <button
          type="button"
          disabled={action.busy}
          className="ws-button ws-button--secondary"
          onClick={() => {
            if (
              window.confirm(
                'Đăng xuất trên tất cả thiết bị, bao gồm thiết bị này?',
              )
            )
              void action.run(async () => {
                await api.identity('/auth/logout-all', { method: 'POST' });
                clear();
                navigate(platform ? '/platform/login' : '/login', {
                  replace: true,
                });
              });
          }}
        >
          Đăng xuất mọi thiết bị
        </button>
      </div>
      {edit && (
        <form
          className="id-buttons"
          onSubmit={(e) => {
            e.preventDefault();
            const number = String(
              new FormData(e.currentTarget).get('phone'),
            ).replace(/[ .-]/g, '');
            void action.run(async () => {
              if (!/^(?:0|[+]84)(?:[35789][0-9]{8}|2[0-9]{9})$/.test(number))
                throw new Error(
                  'Nhập số điện thoại Việt Nam bắt đầu bằng 0 hoặc +84.',
                );
              await api.identity('/auth/me/phone', {
                method: 'PATCH',
                body: { phone: number },
              });
              setEdit(false);
              action.setMessage('Đã cập nhật số điện thoại.');
              reload();
            });
          }}
        >
          <label className="id-field">
            Số điện thoại
            <input
              name="phone"
              type="tel"
              autoComplete="tel"
              maxLength={20}
              required
              defaultValue={phone ?? ''}
            />
          </label>
          <button className="ws-button" disabled={action.busy}>
            Lưu thay đổi
          </button>
          <button
            type="button"
            className="ws-button ws-button--secondary"
            disabled={action.busy}
            onClick={() => setEdit(false)}
          >
            Hủy
          </button>
        </form>
      )}
      <Feedback action={action} />
    </section>
  );
}
