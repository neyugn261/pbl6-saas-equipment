import { useState, type FormEvent } from 'react'
import { api } from '../api/client'
import { AdminDialog } from './administration-ui'
import { useMutation } from './administration-form'

type Site = { id: string; name: string; status: string }

export default function InvitePage({ sites, initial, close, changed }: {
  sites: Site[]; initial: string; close: () => void; changed: () => void
}) {
  const [selected, select] = useState(initial)
  const [result, done] = useState<{ activationToken?: string } | null>(null)
  const { busy, error, run } = useMutation()
  const active = sites.filter(s => s.status === 'ACTIVE')
  const site = active.length === 1 ? active[0] : active.find(s => s.id === selected)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!site || result) return
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email')).trim()
    const fullName = String(form.get('fullName')).trim()
    void run(async () => {
      const response = await api.organization<{ activationToken?: string }>(
        '/site-members/' + site.id + '/invite',
        { method: 'POST', body: { email, fullName } },
      )
      done(response)
    })
  }
  function finish() {
    if (result) changed()
    close()
  }
  return <AdminDialog title="Mời nhân viên" busy={busy} close={finish}>
    {result ? <div className="admin-stack">
      <p role="status">Đã tạo lời mời cho nhân viên tại {site?.name}.</p>
      {result.activationToken && <a href={'/activate#token=' + encodeURIComponent(result.activationToken)}>Liên kết kích hoạt (dev/test)</a>}
      <button type="button" className="ws-button" onClick={finish}>Đóng</button>
    </div> : <form className="admin-stack" onSubmit={submit}>
      {active.length === 1 ? <strong>{site?.name}</strong> :
        <label>Cơ sở<select required disabled={busy} value={site?.id ?? ''} onChange={e => select(e.target.value)}>
          <option value="">Chọn cơ sở</option>
          {active.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select></label>}
      {!active.length && <p>Chưa có cơ sở đang hoạt động để mời nhân viên.</p>}
      <label>Họ tên<input name="fullName" required pattern=".*\S.*" disabled={busy} maxLength={150} /></label>
      <label>Email<input type="email" name="email" disabled={busy} required maxLength={255} /></label>
      <p>Sau khi kích hoạt tài khoản, nhân viên có thể quét QR để báo lỗi cho quản lý cơ sở.</p>
      {error && <p role="alert">{error}</p>}
      <div className="admin-actions site-dialog-actions">
        <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={close}>Hủy</button>
        <button type="submit" className="ws-button ws-button--primary" disabled={busy || !site}>Gửi lời mời</button>
      </div>
    </form>}
  </AdminDialog>
}
