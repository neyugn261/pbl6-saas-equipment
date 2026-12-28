import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { home } from '../../auth/access'
import { safeLoginReturn, type SessionArea } from '../../auth/entry'
import { changeInitial, InitialPasswordRequired, login, useSession } from '../../auth/session'
import { PasswordField } from '../../components/PasswordField'
import LoginExperience from './LoginExperience'
import PlatformLoginExperience from './PlatformLoginExperience'

export default function LoginPage({ area = 'business' }: { area?: SessionArea }) {
  const { profile, setProfile } = useSession()
  const navigate = useNavigate(), location = useLocation()
  const next = safeLoginReturn(new URLSearchParams(location.search).get('next'), area)
  const platform = area === 'platform'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [challenge, setChallenge] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false), alert = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (error) alert.current?.focus() }, [error])
  if (profile) return <Navigate to={next ?? home(profile.roles)} replace />

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return
    pending.current = true
    setBusy(true); setError('')
    try {
      if (challenge) {
        if (password !== confirmation) {
          throw new Error('Mật khẩu xác nhận chưa khớp.')
        }
        await changeInitial(challenge, password)
        setConfirmation('')
        setChallenge('')
      }
      const user = await login({
        email: email.trim().toLowerCase(), password,
      })
      setProfile(user)
      navigate(next ?? home(user.roles), { replace: true })
    } catch (cause) {
      if (cause instanceof InitialPasswordRequired) {
        setChallenge(cause.challenge)
        setPassword('')
        return
      }
      const message = cause instanceof TypeError ? 'Không thể kết nối máy chủ. Vui lòng kiểm tra kết nối và thử lại.' : cause instanceof Error ? cause.message : ''
      setError(message === 'Invalid tenant code, email or password'
        ? 'Email hoặc mật khẩu chưa đúng. Vui lòng kiểm tra lại.'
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
      <h1 id="login-title">{challenge ? 'Đổi mật khẩu tạm' : platform ? 'Đăng nhập quản trị' : 'Đăng nhập'}</h1>
      {!platform && <p>Truy cập không gian làm việc và tiếp tục hành trình phục vụ của bạn.</p>}
      {error && <p className="m1-error" role="alert" ref={alert} tabIndex={-1}>{error}{area!=='platform'&&error.startsWith('Email hoặc mật khẩu chưa đúng')&&<small style={{display:'block'}}>Lần đầu đăng nhập? Mở thư mời để kích hoạt tài khoản. Nếu liên kết hết hạn, hãy nhờ quản trị viên gửi lại.</small>}</p>}
      <fieldset className="public-auth-fields" disabled={busy}>
        <label>
          <span>Email</span>
          <input required type="email" name="email" autoComplete={autocomplete + 'username'}
            autoCapitalize="off" spellCheck={false} maxLength={254}
            placeholder={platform ? 'Email quản trị viên' : 'ban@doanhnghiep.vn'}
            readOnly={!!challenge} value={email} onChange={e => setEmail(e.target.value)} />
        </label>
        <PasswordField label={challenge ? 'Mật khẩu mới' : 'Mật khẩu'} required name="password" maxLength={128}
          autoComplete={autocomplete + (challenge ? 'new-password' : 'current-password')} value={password} onChange={e => setPassword(e.target.value)} />
        {challenge && <PasswordField label="Xác nhận mật khẩu mới" required name="confirm" maxLength={128}
          autoComplete={autocomplete + 'new-password'} value={confirmation} onChange={e => setConfirmation(e.target.value)} />}
        <button className="public-button public-auth-submit" type="submit" disabled={busy}>
          {busy ? 'Đang đăng nhập…' : challenge ? 'Đổi mật khẩu và đăng nhập' : 'Đăng nhập'}
          <ArrowRight size={17} aria-hidden="true" />
        </button>
        {challenge ? <button type="button" onClick={() => { setConfirmation(''); setChallenge(''); setPassword(''); setError('') }}>Quay lại đăng nhập</button>
          : <Link className="public-auth-forgot" to={platform ? '/platform/forgot-password' : '/forgot-password'}>Quên mật khẩu?</Link>}
      </fieldset>
    </form>
  </Experience>
}
