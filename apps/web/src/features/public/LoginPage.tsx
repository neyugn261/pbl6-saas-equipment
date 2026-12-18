import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { home } from '../../auth/access'
import { safeLoginReturn, type SessionArea } from '../../auth/entry'
import { login, useSession } from '../../auth/session'
import { PasswordField } from '../../components/PasswordField'
import LoginExperience from './LoginExperience'
import PlatformLoginExperience from './PlatformLoginExperience'

export default function LoginPage({ area = 'business' }: { area?: SessionArea }) {
  const { profile, setProfile } = useSession()
  const navigate = useNavigate(), location = useLocation()
  const next = safeLoginReturn(new URLSearchParams(location.search).get('next'), area)
  const platform = area === 'platform'
  const [tenantCode, setTenantCode] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false), alert = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (error) alert.current?.focus() }, [error])
  if (profile) return <Navigate to={next ?? home(profile.roles)} replace />

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending.current) return
    pending.current = true
    setBusy(true); setError('')
    try {
      const user = await login({
        email: email.trim().toLowerCase(), password,
        ...(platform ? {} : { tenantCode: tenantCode.trim() }),
      })
      setProfile(user)
      navigate(next ?? home(user.roles), { replace: true })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : ''
      setError(message === 'Invalid tenant code, email or password'
        ? platform ? 'Email hoặc mật khẩu chưa đúng. Vui lòng kiểm tra lại.' : 'Mã doanh nghiệp, email hoặc mật khẩu chưa đúng. Vui lòng kiểm tra lại.'
        : message || 'Chưa thể đăng nhập. Vui lòng thử lại.')
    } finally {
      pending.current = false; setBusy(false)
    }
  }
  const Experience = platform ? PlatformLoginExperience : LoginExperience
  const autocomplete = platform ? 'section-platform ' : 'section-business '
  return <Experience>
    <form className="public-auth-form" onSubmit={submit} aria-busy={busy} aria-labelledby="login-title">
      {!platform && <span className="public-eyebrow">CHÀO MỪNG TRỞ LẠI</span>}
      <h1 id="login-title">{platform ? 'Đăng nhập quản trị' : 'Đăng nhập'}</h1>
      {!platform && <p>Truy cập không gian làm việc và tiếp tục hành trình phục vụ của bạn.</p>}
      {error && <p className="m1-error" role="alert" ref={alert} tabIndex={-1}>{error}</p>}
      <fieldset className="public-auth-fields" disabled={busy}>
        {!platform && <label>
          <span id="login-tenant-label">Mã doanh nghiệp</span>
          <input required name="tenantCode" autoComplete="off" autoCapitalize="characters" spellCheck={false}
            maxLength={50} placeholder="Mã do doanh nghiệp cung cấp" aria-labelledby="login-tenant-label"
            aria-describedby="login-tenant-hint" value={tenantCode} onChange={e => setTenantCode(e.target.value)} />
          <small id="login-tenant-hint">Dành cho nhân viên và khách hàng của doanh nghiệp. Không phải mã số thuế.</small>
        </label>}
        <label>
          <span>Email</span>
          <input required type="email" name="email" autoComplete={autocomplete + 'username'}
            autoCapitalize="off" spellCheck={false} maxLength={254}
            placeholder={platform ? 'Email quản trị viên' : 'ban@doanhnghiep.vn'}
            value={email} onChange={e => setEmail(e.target.value)} />
        </label>
        <PasswordField label="Mật khẩu" required name="password" maxLength={128}
          autoComplete={autocomplete + 'current-password'} value={password} onChange={e => setPassword(e.target.value)} />
        <button className="public-button public-auth-submit" type="submit" disabled={busy}>
          {busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
          <ArrowRight size={17} aria-hidden="true" />
        </button>
        <Link className="public-auth-forgot" to={platform ? '/platform/forgot-password' : '/forgot-password'}>Quên mật khẩu?</Link>
      </fieldset>
    </form>
  </Experience>
}
