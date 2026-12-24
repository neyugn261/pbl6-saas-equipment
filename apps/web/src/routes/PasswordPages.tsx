import { useId, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { ArrowLeft, KeyRound, X } from 'lucide-react'
import { PageTitle } from '../components/PageTitle'
import { PasswordField } from '../components/PasswordField'
import { ApiError } from '../api/client'
import { useSession } from '../auth/session'
import { loginPathForArea, sessionAreaForPath } from '../auth/entry'
import { changePassword, forgotPassword, passwordProblem, resetPassword, resetReissuedPassword } from '../auth/password'
import AuthStory, { AuthBrand } from './AuthStory'
import PlatformLoginExperience from '../features/public/PlatformLoginExperience'
import './password-pages.css'

function errorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 429) return 'Thao tác quá nhiều lần. Vui lòng đợi rồi thử lại.'
    if (error.status === 503) return 'Dịch vụ khôi phục mật khẩu hiện không khả dụng.'
    if (error.code === 'INVALID_PASSWORD_RESET') return 'Mã xác nhận không đúng hoặc đã hết hạn. Hãy yêu cầu mã mới.'
    if (error.code === 'CURRENT_PASSWORD_INVALID') return 'Mật khẩu hiện tại không đúng.'
    return error.message
  }
  return error instanceof Error ? error.message : 'Không thể kết nối đến Identity.'
}

function challengeFromHash(hash: string) {
  const challenge = new URLSearchParams(hash.slice(1)).get('challenge') ?? ''
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(challenge) ? challenge : ''
}

export function ForgotPasswordPage() {
  const { profile } = useSession()
  const { hash, pathname } = useLocation()
  const loginPath = loginPathForArea(sessionAreaForPath(pathname))
  const linkedChallenge = challengeFromHash(hash)
  const [email, setEmail] = useState('')
  const [challengeId, setChallengeId] = useState(linkedChallenge)
  const [otp, setOtp] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  if (profile && !linkedChallenge && !done) return <Navigate to={loginPath} replace />

  async function requestCode(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try {
      const result = await forgotPassword({ email: email.trim() })
      setChallengeId(result.challengeId)
      setOtp('')
    } catch (cause) { setError(errorMessage(cause)) }
    finally { setBusy(false) }
  }

  async function submitReset(event: FormEvent) {
    event.preventDefault()
    const issue = passwordProblem(password)
    if (issue || password !== confirm) {
      setError(issue || 'Hai mật khẩu không khớp.')
      return
    }
    setBusy(true); setError('')
    try {
      await resetPassword({ challengeId, otp, newPassword: password })
      setPassword(''); setConfirm(''); setOtp(''); setDone(true)
    } catch (cause) { setError(errorMessage(cause)) }
    finally { setBusy(false) }
  }

  const content = <section className={loginPath === '/platform/login' ? 'platform-auth-recovery' : 'm1-card m1-form password-recovery__card'}>
      <span className="m1-eyebrow">KHÔI PHỤC TÀI KHOẢN</span>
      <PageTitle title="Quên mật khẩu?" back={{ to: loginPath, label: 'Về đăng nhập' }} />
      <p className="password-recovery__intro">Nhập email đăng nhập để yêu cầu mã xác nhận và đặt mật khẩu mới.</p>
      {error && <p role="alert" className="m1-error">{error}</p>}
      {done ? <div className="password-recovery__success" role="status">
        <strong>Đã đặt lại mật khẩu</strong>
        <p>Đăng nhập lại bằng mật khẩu mới để tiếp tục công việc.</p>
        <Link to={loginPath}>Về đăng nhập</Link>
        {loginPath === '/login' && <p><Link to="/platform/login">Đăng nhập quản trị nền tảng</Link></p>}
      </div> : <>
        <section className="password-recovery__step" aria-label="Yêu cầu mã xác nhận">
          <h2>Nhận mã xác nhận</h2>
          <form onSubmit={requestCode} className="m2-editor password-form">
            <label>Email đăng nhập<input required type="email" autoComplete="email" disabled={busy} value={email} onChange={e => { setEmail(e.target.value); setChallengeId('') }} /></label>
            <button type="submit" disabled={busy}>{challengeId && email ? 'Gửi mã mới' : 'Gửi mã xác nhận'}</button>
          </form>
        </section>
        {challengeId && <section className="password-recovery__step password-recovery__step--reset" aria-label="Đặt lại mật khẩu">
          <h2>Đặt lại mật khẩu</h2>
          <p role="status">{email
            ? 'Nếu xác định được tài khoản, Servio sẽ gửi mã xác nhận và liên kết đặt lại mật khẩu qua email.'
            : 'Nhập mã xác nhận trong email và chọn mật khẩu mới.'}</p>
          <form onSubmit={submitReset} className="m2-editor password-form">
            <label>Mã xác nhận 6 chữ số<input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" value={otp} onChange={e => setOtp(e.target.value)} /></label>
            <PasswordField label="Mật khẩu mới" required autoComplete="new-password" minLength={8} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} />
            <PasswordField label="Nhập lại mật khẩu" required autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} />
            <button type="submit" disabled={busy}>Đặt lại mật khẩu</button>
          </form>
        </section>}
      </>}
    </section>
  return loginPath === '/platform/login'
    ? <PlatformLoginExperience>{content}</PlatformLoginExperience>
    : <div className="m1-login password-recovery"><AuthStory />{content}</div>
}

export function ReissuedPasswordPage() {
  const { hash } = useLocation()
  const challenge = challengeFromHash(hash)
  return <ReissuedPasswordForm key={challenge} challengeId={challenge} />
}

function ReissuedPasswordForm({ challengeId }: { challengeId: string }) {
  const [temporaryPassword, setTemporaryPassword] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !challengeId) return
    const issue = passwordProblem(password)
    if (issue || password !== confirm) {
      setError(issue || 'Hai mật khẩu mới không khớp.')
      return
    }
    if (password === temporaryPassword.trim()) {
      setError('Hãy chọn mật khẩu mới khác mật khẩu tạm.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await resetReissuedPassword({ challengeId, temporaryPassword: temporaryPassword.trim(), newPassword: password })
      setTemporaryPassword('')
      setPassword('')
      setConfirm('')
      setDone(true)
    } catch (cause) { setError(errorMessage(cause)) }
    finally { setBusy(false) }
  }

  return <div className="m1-login activation-page">
    <main className="m1-card activation-card" aria-labelledby="reissued-password-title">
      <header className="activation-card__header">
        <AuthBrand />
        <h1 id="reissued-password-title">Đặt mật khẩu mới</h1>
        {challengeId && !done && <p>Nhập mật khẩu tạm trong email và chọn mật khẩu mới cho tài khoản Servio.</p>}
      </header>
      {!challengeId ? <p className="m1-error" role="alert">Liên kết cấp lại không hợp lệ. Hãy mở liên kết trong email cấp lại mật khẩu.</p>
        : done ? <div className="password-recovery__success" role="status">
          <strong>Đã đặt lại mật khẩu</strong><p>Bạn có thể đăng nhập bằng mật khẩu mới.</p>
        </div> : <form className="m1-form" onSubmit={submit} aria-busy={busy}>
          {error && <p className="m1-error" role="alert">{error}</p>}
          <PasswordField label="Mật khẩu tạm" autoComplete="off" required maxLength={128} value={temporaryPassword} onChange={event => setTemporaryPassword(event.target.value)} />
          <PasswordField label="Mật khẩu mới" hint="Ít nhất 8 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt."
            autoComplete="new-password" required minLength={8} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} />
          <PasswordField label="Nhập lại mật khẩu mới" autoComplete="new-password" required maxLength={128} value={confirm} onChange={event => setConfirm(event.target.value)} />
          <button type="submit" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu mật khẩu mới'}</button>
        </form>}
      <footer className="activation-card__footer">
        <Link to="/login"><ArrowLeft size={16} aria-hidden="true" /> Về đăng nhập</Link>
      </footer>
    </main>
  </div>
}

export function ChangePasswordPanel() {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [formVersion, setFormVersion] = useState(0)
  function resetFields() {
    setCurrentPassword('')
    setNewPassword('')
    setConfirm('')
    setError('')
    setFormVersion(version => version + 1)
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const issue = passwordProblem(newPassword)
    if (issue || newPassword !== confirm) { setError(issue || 'Hai mật khẩu không khớp.'); return }
    setBusy(true); setError('')
    try {
      await changePassword({ currentPassword, newPassword })
      dialog.current?.close()
    } catch (cause) { setError(errorMessage(cause)) }
    finally { setBusy(false) }
  }
  return <>
    <button type="button" className="ws-button ws-button--secondary" onClick={() => dialog.current?.showModal()}>
      <KeyRound size={16} aria-hidden="true" /> Đổi mật khẩu
    </button>
    <dialog ref={dialog} aria-labelledby={titleId} className="password-change"
      onCancel={event => { if (busy) event.preventDefault() }} onClose={resetFields}>
      <header>
        <h2 id={titleId}>Đổi mật khẩu</h2>
        <button type="button" className="password-change-close" disabled={busy} aria-label="Đóng popup"
          onClick={() => dialog.current?.close()}><X size={18} aria-hidden="true" /></button>
      </header>
      <p>Sau khi đổi mật khẩu, bạn cần đăng nhập lại.</p>
      <form key={formVersion} onSubmit={submit} className="live-form password-form">
        {error && <p role="alert" className="m1-error">{error}</p>}
        <fieldset disabled={busy}>
          <PasswordField label="Mật khẩu hiện tại" required autoComplete="current-password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} />
          <PasswordField label="Mật khẩu mới" required autoComplete="new-password" minLength={8} maxLength={128} value={newPassword} onChange={e => setNewPassword(e.target.value)} />
          <PasswordField label="Nhập lại mật khẩu mới" required autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} />
          <div className="ws-form-actions admin-form-actions">
            <button type="button" className="ws-button ws-button--secondary" onClick={() => dialog.current?.close()}>Hủy</button>
            <button type="submit" className="ws-button">{busy ? 'Đang lưu…' : 'Lưu mật khẩu'}</button>
          </div>
        </fieldset>
      </form>
    </dialog>
  </>
}
