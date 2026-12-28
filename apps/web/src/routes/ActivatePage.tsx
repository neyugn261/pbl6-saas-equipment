import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { safeLoginReturn,sessionAreaForPath,loginPathForArea } from '../auth/entry'
import { home } from '../auth/access'
import { activate, useSession } from '../auth/session'
import { PasswordField } from '../components/PasswordField'
import { AuthBrand } from './AuthStory'
import './password-pages.css'

export default function ActivatePage() {
  const { profile, setProfile } = useSession()
  const navigate = useNavigate()
  const location = useLocation()
  const area=sessionAreaForPath(location.pathname)
  const next=safeLoginReturn(new URLSearchParams(location.search).get('next'),area)
  const token = new URLSearchParams(location.hash.slice(1)).get('token')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (profile) return <Navigate to={home(profile.roles)} replace />

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!token || busy) return
    if (password !== confirm) {
      setError('Hai mật khẩu không khớp.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const user = await activate({ token, password })
      setProfile(user)
      navigate(next??home(user.roles), { replace: true })
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Không thể kích hoạt tài khoản.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="m1-login activation-page">
      <main className="m1-card activation-card" aria-labelledby="activation-title">
        <header className="activation-card__header">
          <AuthBrand />
          <h1 id="activation-title">Kích hoạt tài khoản</h1>
          {token && <p>Đặt mật khẩu để bắt đầu sử dụng Servio.</p>}
        </header>
        {!token ? (
          <p className="m1-error" role="alert">
            Liên kết kích hoạt không hợp lệ. Hãy mở lại liên kết trong email mời.
          </p>
        ) : (
          <form className="m1-form" onSubmit={submit} aria-busy={busy}>
            {error && (
              <p className="m1-error" role="alert">
                {error}
              </p>
            )}
            <PasswordField
              label="Mật khẩu mới"
              hint="Ít nhất 8 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt."
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <PasswordField
              label="Nhập lại mật khẩu"
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
            />
            <button type="submit" disabled={busy}>
              {busy ? 'Đang kích hoạt…' : 'Kích hoạt tài khoản'}
            </button>
          </form>
        )}
        <footer className="activation-card__footer">
          <Link to={loginPathForArea(area)}>
            <ArrowLeft size={16} aria-hidden="true" /> Về đăng nhập
          </Link>
        </footer>
      </main>
    </div>
  )
}
