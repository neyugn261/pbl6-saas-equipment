import { useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api/client';
import { passwordProblem } from '../auth/password';
import { useDirectory, errorText } from './registration-data';
import './site-issues.css';
function accountError(err: unknown, mode: string) {
  if (!(err instanceof ApiError) || err.code !== 'VALIDATION_FAILED') return errorText(err);
  const messages = new Map([
    ['email', 'Email đăng nhập không hợp lệ. Hãy kiểm tra lại địa chỉ email.'],
    ['fullName', 'Họ và tên cần từ 1 đến 150 ký tự.'],
    ['phone', 'Số điện thoại dài tối đa 30 ký tự.'],
    ['customerSiteId', 'Cơ sở không hợp lệ. Hãy tải lại trang và chọn lại cơ sở.'],
    ['provisionKey', 'Hãy tải lại trang rồi thử cấp tài khoản lại.'],
  ]);
  const details = Array.isArray(err.details) ? err.details : [];
  if (details.some(item => String(item).includes('temporaryPassword'))) {
    if (mode === 'new') return 'Dịch vụ tài khoản đang chạy phiên bản cũ. Hãy cập nhật Identity Service để gửi lời mời qua email.';
    if (mode === 'reset') return 'Mật khẩu tạm cần có chữ hoa, chữ thường, số và ký tự đặc biệt.';
  }
  const errors = details.map(item => messages.get(String(item).split(' ')[0])).filter(Boolean);
  return [...new Set(errors)].join(' ') || 'Dữ liệu tài khoản không hợp lệ. Hãy kiểm tra lại các trường đã nhập.';
}
type Site = { id: string; name: string; status?: string };
type Manager = {
  id: string;
  fullName: string;
  email: string;
  status: string;
  provisionSiteId: string;
  customerLink?: { status: string; customerSiteId: string };
  assignment?: string;
};
export function SiteAccounts({ site }: { site: Site }) {
  const dialog = useRef<HTMLDialogElement>(null),
    [rev, reload] = useState(0),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [visible, show] = useState(false),
    [mode, select] = useState(''),
    [key, next] = useState(() => crypto.randomUUID());
  const path = '/sites/' + site.id + '/manager',
    current = useDirectory<{
      manager: { userId: string; revision: number } | null;
    }>('organization', path, rev);
  const users = useDirectory<Manager[]>('identity', '/site-managers', rev);
  const link = current.value?.manager,
    account = users.value?.find((u) => u.id === link?.userId);
  const options = users.value?.filter(
    (u) =>
      (u.status === 'ACTIVE' || u.status === 'INVITED') &&
      u.customerLink?.status !== 'ACTIVE' &&
      u.id !== link?.userId,
  );
  function open() {
    select(link ? 'view' : 'new');
    show(false);
    fail('');
    dialog.current?.showModal();
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      data = new FormData(form);
    wait(true);
    fail('');
    try {
      let temporaryPassword: string | undefined;
      if (mode === 'reset') {
        temporaryPassword = String(data.get('password') ?? '');
        const problem = passwordProblem(temporaryPassword);
        if (problem) throw new Error(problem);
        if (temporaryPassword !== data.get('confirmation'))
          throw new Error('Mật khẩu xác nhận chưa khớp.');
      }
      const expected = link
        ? { expectedUserId: link.userId, revision: link.revision }
        : {};
      if (mode === 'new') {
        const fullName = String(data.get('name') ?? '').trim();
        if (!fullName) throw new Error('Vui lòng nhập họ và tên.');
        const result = await api.identity<Manager>('/site-managers', {
          method: 'POST',
          body: {
            provisionKey: key,
            customerSiteId: site.id,
            fullName,
            email: String(data.get('email') ?? '').trim(),
            phone: String(data.get('phone') ?? '').trim() || undefined,
          },
        });
        next(crypto.randomUUID());
        form.reset();
        if (result.assignment === 'PENDING') {
          select('assign');
          throw new Error('Đã xếp hàng gửi lời mời. Hãy thử phân công lại.');
        }
      } else if (mode === 'assign')
        await api.organization(path, {
          method: 'PUT',
          body: { ...expected, userId: data.get('userId') },
        });
      else if (mode === 'revoke')
        await api.organization(path, { method: 'DELETE', body: expected });
      else
        await api.identity(
          '/site-managers/' +
            link?.userId +
            '/' +
            (mode === 'lock' ? 'lock' : 'reset-temporary-password'),
          {
            method: 'POST',
            body: mode === 'lock' ? undefined : { temporaryPassword },
          },
        );
      dialog.current?.close();
      select('');
    } catch (err) {
      fail(accountError(err, mode));
    } finally {
      wait(false);
      reload((v) => v + 1);
    }
  }
  return (
    <>
      {account?.fullName ||
        (link
          ? 'Đang đồng bộ'
          : current.loading
            ? 'Đang tải…'
            : 'Chưa phân công')}{' '}
      {account?.status === 'INVITED' ? ' · Chờ kích hoạt' : ''}
      {account?.status === 'SUSPENDED' ? ' · Đã khóa' : ''}
      {current.error || users.error ? (
        <button onClick={() => reload((v) => v + 1)}>Thử lại</button>
      ) : (
        <button
          className="site-action"
          disabled={!current.value || site.status !== 'ACTIVE'}
          onClick={open}
        >
          {link ? 'Xem / Thay đổi' : '+ Cấp tài khoản'}
        </button>
      )}
      <dialog className="site-dialog" ref={dialog} onClose={() => select('')}>
        <h2>
          {mode === 'new' ? 'Thêm nhân viên quản lý cơ sở' : 'Quản lý cơ sở'} ·{' '}
          {site.name}
        </h2>
        {account && (
          <p>
            {account.fullName} · {account.email}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        {mode === 'view' ? (
          <>
            <button onClick={() => select('assign')}>Thay người</button>
            <button onClick={() => select('revoke')}>Thu hồi</button>
            <button onClick={() => select('lock')}>Khóa tài khoản</button>
            {account?.status !== 'INVITED' && <button onClick={() => select('reset')}>Cấp lại mật khẩu</button>}
          </>
        ) : (
          mode && (
            <form key={mode} onSubmit={submit}>
              {mode === 'new' && (
                <>
                  <p>Người nhận mở liên kết trong email để tự đặt mật khẩu trong vòng 24 giờ.</p>
                  <label>
                    Họ và tên
                    <input required name="name" maxLength={150} />
                  </label>
                  <label>
                    Email đăng nhập
                    <input required type="email" name="email" maxLength={255} />
                  </label>
                  <label>
                    Số điện thoại
                    <input name="phone" maxLength={30} />
                  </label>
                  <label>
                    Cơ sở phụ trách
                    <select disabled>
                      <option>{site.name}</option>
                    </select>
                  </label>
                </>
              )}
              {mode === 'reset' && (
                <>
                  <small>
                    8–128 ký tự, tối đa 72 byte, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.
                  </small>
                  <label>
                    Mật khẩu tạm
                    <input
                      type={visible ? 'text' : 'password'}
                      required
                      minLength={8}
                      name="password"
                      autoComplete="new-password"
                    />
                  </label>
                  <button type="button" onClick={() => show(!visible)}>
                    {visible ? 'Ẩn' : 'Hiện'} mật khẩu
                  </button>
                  <label>
                    Xác nhận mật khẩu
                    <input
                      type="password"
                      required
                      name="confirmation"
                      autoComplete="new-password"
                    />
                  </label>
                </>
              )}
              {mode === 'assign' && (
                <label>
                  Nhân viên chờ phân công
                  <select required name="userId">
                    <option value="">Chọn tài khoản</option>
                    {options?.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.fullName} · {o.email}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {mode === 'assign' && link && !options?.length && (
                <p>
                  Chưa có tài khoản chờ. Thu hồi phân công để cấp tài khoản mới.
                </p>
              )}
              <button disabled={busy}>
                {mode === 'new'
                  ? 'Gửi lời mời'
                  : mode === 'lock'
                    ? 'Xác nhận khóa'
                    : mode === 'revoke'
                      ? 'Xác nhận thu hồi'
                      : 'Xác nhận'}
              </button>
              {mode === 'new' && !!options?.length && (
                <button type="button" onClick={() => select('assign')}>
                  Gán tài khoản chờ ({options.length})
                </button>
              )}
            </form>
          )
        )}
        <button disabled={busy} onClick={() => dialog.current?.close()}>
          Hủy
        </button>
      </dialog>
    </>
  );
}
