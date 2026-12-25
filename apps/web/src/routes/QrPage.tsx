import { useSupportRequest } from './use-support-request'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { creators, has } from '../auth/access'
import { useSession } from '../auth/session'
import type { EquipmentRecord } from '../types/domain'

import { MemberQr } from './SiteMembers'
export default function QrPage() {
  const {profile}=useSession()
  const {token}=useParams()
  return profile?.roles.includes('CUSTOMER_USER') && token ? <MemberQr key={token} token={token}/> : <EquipmentQr/>
}
function EquipmentQr() {
  const { token } = useParams()
  const { profile } = useSession()
  const [resolved, setResolved] = useState<{
    token: string
    equipment?: EquipmentRecord
    error?: string
  } | null>(null)
  const loading = resolved?.token !== token
  const equipment = resolved && resolved.token === token ? resolved.equipment : null
  const request = useSupportRequest(undefined, equipment?.id)
  const error = resolved && resolved.token === token ? resolved.error : null

  useEffect(() => {
    let active = true
    if (!token) return
    api
      .asset<EquipmentRecord>(`/qr/${encodeURIComponent(token)}`)
      .then((result) => {
        if (active) setResolved({ token, equipment: result })
      })
      .catch((cause) => {
        if (!active) return
        const message =
          cause instanceof ApiError && cause.status === 404
            ? 'Không tìm thấy thiết bị hoặc bạn không có quyền truy cập.'
            : cause instanceof Error
              ? cause.message
              : 'Không thể mở mã QR.'
        setResolved({ token, error: message })
      })
    return () => {
      active = false
    }
  }, [token])

  return (
    <>
      <header className="m1-header">
        <h1>Thiết bị từ mã QR</h1>
      </header>
      {request.content}
      {loading ? (
        <p role="status">Đang kiểm tra mã QR…</p>
      ) : error ? (
        <p className="m1-error" role="alert">
          {error}
        </p>
      ) : (
        equipment && (
          <div className="m1-card">
            <h2>{equipment.assetCode}</h2>
            <p>Số sê-ri: {equipment.serialNumber}</p>
            <p>Trạng thái: {equipment.status}</p>
            <div className="m1-actions">
              <Link className="m1-button" to={profile?.roles.includes('CUSTOMER_SITE_MANAGER') ? '/portal/site-equipment?equipment='+equipment.id+'&report=1' : `/equipment/${equipment.id}`}>
                {profile?.roles.includes('CUSTOMER_SITE_MANAGER')?'Báo lỗi cơ sở':'Xem thiết bị'}
              </Link>
              {profile &&
                has(profile.roles, creators) &&
                equipment.status !== 'RETIRED' && (
                  <button type="button" className="m1-button" aria-haspopup="dialog" onClick={() => request.open()}>
                    Tạo yêu cầu hỗ trợ
                  </button>
                )}
            </div>
            {profile?.roles.includes('CUSTOMER_ADMIN') && equipment.status!=='RETIRED' && <AdminReport equipmentId={equipment.id}/>}
          </div>
        )
      )}
    </>
  )
}

function AdminReport({equipmentId}:{equipmentId:string}){
  const navigate=useNavigate()
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  return <details className="site-work">
    <summary>Ghi nhận báo lỗi nội bộ</summary>
    <article><form onSubmit={async e=>{
      e.preventDefault()
      const form=new FormData(e.currentTarget)
      wait(true)
      try{
        const report=await api.requestsLive<{id:string}>('/service-requests/issue-reports',{method:'POST',body:{equipmentId,title:form.get('title'),description:form.get('description')}})
        navigate('/portal/issues?id='+report.id)
      }catch(cause){fail(cause instanceof Error?cause.message:'Chưa lưu được báo lỗi.')}
      finally{wait(false)}
    }}>
      <label>Sự cố<input name="title" required maxLength={200}/></label>
      <label>Mô tả<textarea name="description" required maxLength={10000}/></label>
      {error&&<p role="alert">{error}</p>}
      <button disabled={busy}>Lưu báo lỗi nội bộ</button>
    </form></article>
  </details>
}
