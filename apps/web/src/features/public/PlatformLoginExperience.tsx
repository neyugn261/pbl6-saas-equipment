import { useEffect, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { Wrench } from 'lucide-react'
import './public.css'
import './login.css'
import './platform-login.css'

export default function PlatformLoginExperience({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  useEffect(() => {
    document.title = pathname.includes('forgot-password')
      ? 'Servio Admin — Khôi phục mật khẩu'
      : 'Servio Admin — Đăng nhập'
  }, [pathname])
  return <div className="public-site platform-auth">
    <a className="public-skip" href="#platform-auth-main">Đến phần đăng nhập</a>
    <main id="platform-auth-main" className="platform-auth-layout">
      <section className="platform-auth-form-surface" aria-label="Quản trị nền tảng Servio">
        <header className="platform-auth-brand" aria-label="Servio Admin">
          <span className="platform-auth-mark"><Wrench size={21} aria-hidden="true" /></span>
          <strong>servio</strong>
          <span className="platform-auth-label">Admin</span>
        </header>
        {children}
      </section>
    </main>
  </div>
}
