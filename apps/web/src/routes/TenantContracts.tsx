import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Download, FileText, Paperclip, Plus } from 'lucide-react'
import { api } from '../api/client'
import { StatusBadge } from '../components/Badges'
import { ServiceCard, ServiceFacts } from '../features/workspace/ServiceDetailUI'
import type { Page } from '../types/domain'
import { AdminDialog, Feedback, Field, Pager, Screen, State } from './administration-ui'
import { useMutation, values } from './administration-form'
import { useDirectory } from './registration-data'
import { contractDate, contractDetailPath, contractStatuses, type TenantContract } from './tenant-contract-data'
import CommercialFields from '../features/platform/CommercialFields'
import { TenantSubscriptionOverview } from '../features/platform/PlatformPages'
import { money } from '../features/platform/platform-data'

const pathFor = (row: TenantContract) => `/tenants/${row.tenantId}/contracts/${row.id}`
const statusTones = { UPCOMING: 'INVITED', ACTIVE: 'ACTIVE', EXPIRING: 'AWAITING_INFO', EXPIRED: 'OUT_OF_WARRANTY', TERMINATED: 'CANCELLED' }

export function ContractRows({ rows, showTenant = false }: { rows: TenantContract[]; showTenant?: boolean }) {
  if (rows.length === 0) return <p className="contract-panel-inset">Chưa có hợp đồng phù hợp.</p>
  return (
    <div className="ws-table-wrap">
      <table className="ws-table">
        <thead><tr><th>Số hợp đồng</th><th>Gói dịch vụ</th><th>Điều khoản kỳ ký</th><th>Thời hạn pháp lý</th><th>Trạng thái pháp lý</th></tr></thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.id}>
              <td data-label="Số hợp đồng">
                <Link className="ws-text-link" to={contractDetailPath(row.tenantId, row.id)}>{row.number}</Link>
                {showTenant && <small>{row.tenant.name}</small>}
              </td>
              <td data-label="Gói dịch vụ">{row.plan}</td>
              <td>{row.commercial ? <>{money(row.commercial.monthlyPrice)} / tháng<small>Giá trị kỳ: {money(row.commercial.total)}</small></> : 'Chưa xác định giá'}</td>
              <td data-label="Thời hạn">{contractDate(row.startsOn)} – {contractDate(row.endsOn)}</td>
              <td data-label="Trạng thái"><StatusBadge status={statusTones[row.status]} label={contractStatuses[row.status]} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function TenantContracts({ tenantId, plan }: { tenantId: string; plan: string }) {
  const navigate = useNavigate()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('')
  const [revision, refresh] = useState(0)
  const [creating, setCreating] = useState(false)
  const base = `/tenants/${tenantId}/contracts`
  const listing = useDirectory<Page<TenantContract>>('organization', `${base}?page=${page}&pageSize=20${status ? `&status=${status}` : ''}`, revision)
  const reload = () => refresh(value => value + 1)

  return (
    <ServiceCard title="Hợp đồng sử dụng PBL6" flushBody actions={
      <div className="ws-actions">
        <a className="ws-button ws-button--secondary" href={`${import.meta.env.BASE_URL}templates/mau-hop-dong-pbl6.pdf`} download>
          <Download size={16} aria-hidden="true" /> Tải hợp đồng mẫu
        </a>
        <button type="button" className="ws-button" aria-haspopup="dialog" onClick={() => setCreating(true)}>
          <Plus size={16} aria-hidden="true" /> Thêm hợp đồng
        </button>
      </div>}>
      {creating && <ContractEditor path={base} plan={plan} close={() => setCreating(false)}
        saved={row => navigate(contractDetailPath(row.tenantId, row.id))} />}
      <div className="contract-panel-inset">
        <div className="admin-filter contract-list-toolbar">
          <label>Trạng thái hợp đồng
            <select value={status} onChange={e => { setStatus(e.target.value); setPage(1) }}>
              <option value="">Tất cả trạng thái</option>
              {Object.entries(contractStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        </div>
        <State {...listing} retry={reload} />
      </div>
      {listing.value && <>
        <ContractRows rows={listing.value.items} />
        {(page > 1 || listing.value.total > 20) && <Pager page={page} total={listing.value.total} change={setPage} />}
      </>}
    </ServiceCard>
  )
}

function contractFacts(row: TenantContract) {
  return [
    { label: 'Gói dịch vụ', value: row.plan },
    { label: 'Ngày ký', value: contractDate(row.signedOn) },
    { label: 'Hiệu lực từ', value: contractDate(row.startsOn) },
    { label: 'Hiệu lực đến', value: contractDate(row.endsOn) },
    { label: 'Đại diện PBL6', value: row.platformRepresentative },
    { label: 'Đại diện doanh nghiệp', value: row.vendorRepresentative },
  ]
}

function contractTerms(row: TenantContract) {
  return [
    ...(row.commercial ? [{ label: 'Giá trị kỳ phí đã ký', value: money(row.commercial.total) },
      { label: 'Đơn giá tháng thỏa thuận', value: money(row.commercial.monthlyPrice) },
      { label: 'Số tháng / chiết khấu', value: `${row.commercial.months} tháng · ${row.commercial.discountBps / 100}%` }] : []),
    { label: 'Phạm vi dịch vụ', value: row.scope },
    ...(row.limits ? [{ label: 'Giới hạn đã thỏa thuận', value: row.limits }] : []),
    ...(row.support ? [{ label: 'Mức hỗ trợ', value: row.support }] : []),
    ...(row.reason ? [{ label: row.status === 'TERMINATED' ? 'Lý do chấm dứt' : 'Căn cứ gia hạn', value: row.reason }] : []),
  ]
}

export function TenantContractDetailPage() {
  const { tenantId, contractId } = useParams()
  if (!tenantId || !contractId) return <Screen title="Chi tiết hợp đồng"><p role="alert">Thiếu thông tin hợp đồng.</p></Screen>
  return <TenantContractDetail key={`${tenantId}:${contractId}`} tenantId={tenantId} contractId={contractId} />
}

function TenantContractDetail({ tenantId, contractId }: { tenantId: string; contractId: string }) {
  const action = useMutation()
  const [revision, refresh] = useState(0)
  const [dialog, setDialog] = useState<'renew' | 'terminate' | 'legacy' | null>(null)
  const history = useDirectory<TenantContract[]>('organization', `/tenants/${encodeURIComponent(tenantId)}/contracts/${encodeURIComponent(contractId)}/history`, revision)
  const current = history.value?.[0]
  const reload = () => refresh(value => value + 1)

  function download(row: TenantContract) {
    void action.run(async () => {
      const blob = await api.organization<Blob>(`${pathFor(row)}/attachment`, { responseType: 'blob' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = row.attachment?.name ?? 'hop-dong.pdf'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    })
  }

  function terminate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!current) return
    const body = values(event)
    void action.run(async () => {
      await api.organization(`${pathFor(current)}/terminate`, { method: 'POST', body })
      setDialog(null)
      reload()
      action.setMessage('Đã ghi nhận chấm dứt hợp đồng.')
    })
  }

  const status = current && <StatusBadge status={statusTones[current.status]} label={contractStatuses[current.status]} />
  return <Screen title={current ? `Hợp đồng ${current.number}` : 'Chi tiết hợp đồng'}
    description={current ? `${current.tenant.name} · ${current.tenant.code}` : undefined}
    back={{ to: `/admin/tenants/${encodeURIComponent(tenantId)}#section=contracts`, label: 'Về danh sách hợp đồng' }}
    actions={current && <>
      {status}
      {current.status !== 'TERMINATED' && <>
        {!current.commercial && <button className="ws-button ws-button--secondary" onClick={() => setDialog('legacy')}>Xác nhận điều khoản legacy</button>}
        <button type="button" className="ws-button ws-button--secondary" aria-haspopup="dialog" disabled={action.busy} onClick={() => { action.setMessage(''); setDialog('terminate') }}>Chấm dứt hợp đồng</button>
        <button type="button" className="ws-button" aria-haspopup="dialog" disabled={action.busy} onClick={() => { action.setMessage(''); setDialog('renew') }}>Gia hạn</button>
      </>}
    </>}>
    <State {...history} retry={reload} />
    <TenantSubscriptionOverview key={`${tenantId}:${revision}`} tenantId={tenantId} />
    {dialog !== 'terminate' && <Feedback action={action} />}
    {current && <div className="sd-columns contract-detail-columns">
      <div className="sd-stack">
        <ServiceCard title="Thông tin hợp đồng">
          <ServiceFacts items={contractFacts(current)} />
        </ServiceCard>
        <ServiceCard title="Điều khoản dịch vụ">
          <div className="contract-term-facts"><ServiceFacts items={contractTerms(current)} /></div>
        </ServiceCard>
      </div>
      <div className="sd-stack">
        <ServiceCard title="Tài liệu hợp đồng">
          {current.attachment ? <div className="contract-document">
            <span><FileText size={18} aria-hidden="true" /></span>
            <strong>{current.attachment.name}</strong>
            <button type="button" className="ws-button ws-button--secondary" disabled={action.busy} onClick={() => download(current)}>
              <Download size={15} aria-hidden="true" /> Tải PDF
            </button>
          </div> : <p className="admin-field-hint">Chưa có bản hợp đồng đính kèm.</p>}
        </ServiceCard>
        <ServiceCard title="Lịch sử phiên bản">
          <ol className="contract-version-list">
            {history.value?.map(row => <li key={row.id}>
              {row.id === current.id ? <div className="contract-version-current">
                <strong>Phiên bản {row.revision}</strong>
                <span className="admin-field-hint">Hiện tại · {new Date(row.createdAt).toLocaleDateString('vi-VN')}</span>
              </div> : <details>
                <summary>Phiên bản {row.revision} · {new Date(row.createdAt).toLocaleDateString('vi-VN')}</summary>
                <div className="contract-version-content">
                  <ServiceFacts items={[...contractFacts(row), ...contractTerms(row)]} />
                  {row.attachment && <button type="button" className="ws-button ws-button--secondary" disabled={action.busy} onClick={() => download(row)}>
                    <Download size={15} aria-hidden="true" /> Tải bản đính kèm
                  </button>}
                </div>
              </details>}
            </li>)}
          </ol>
        </ServiceCard>
      </div>
    </div>}
    {current && dialog === 'renew' && <ContractEditor path={`${pathFor(current)}/renew`} contract={current} plan={current.plan}
      close={() => setDialog(null)} saved={() => { setDialog(null); reload(); action.setMessage('Đã gia hạn hợp đồng.') }} />}
    {current && dialog === 'legacy' && <ContractEditor legacy path={`/platform/tenants/${tenantId}/contracts/${current.id}/confirm-terms`} contract={current} plan={current.plan}
      close={() => setDialog(null)} saved={() => { setDialog(null); reload(); action.setMessage('Đã xác nhận điều khoản thương mại từ thỏa thuận hiện hữu.') }} />}
    {current && dialog === 'terminate' && <AdminDialog title="Chấm dứt hợp đồng" busy={action.busy} close={() => setDialog(null)}>
      <form className="live-form admin-form" onSubmit={terminate}>
        <Feedback action={action} />
        <fieldset disabled={action.busy}>
          <Field name="reason" label="Lý do chấm dứt" max={1000} required />
          <p>Chấm dứt có hiệu lực ngay và hủy toàn bộ kỳ tương lai đã ký thuộc cùng số hợp đồng. Hợp đồng độc lập khác được giữ nguyên. Không tính hoàn tiền.</p>
          <div className="ws-form-actions admin-form-actions">
            <button type="button" className="ws-button ws-button--secondary" onClick={() => setDialog(null)}>Hủy</button>
            <button type="submit" className="ws-button platform-danger">{action.busy ? "Đang xử lý…" : "Xác nhận chấm dứt"}</button>
          </div>
        </fieldset>
      </form>
    </AdminDialog>}
  </Screen>
}

function ContractEditor({ path, plan, contract, close, saved, legacy = false }: {
  legacy?: boolean;
  path: string; plan: string; contract?: TenantContract; close: () => void; saved: (row: TenantContract) => void;
}) {
  const action = useMutation()
  const [dirty, setDirty] = useState(false)
  const canClose = () => !dirty || window.confirm('Bỏ thay đổi hợp đồng chưa lưu?')
  const dismiss = () => { if (canClose()) close() }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    for (const key of ['limits', 'support', 'file']) {
      const field = form.get(key)
      if (field === '' || (field instanceof File && field.size === 0)) form.delete(key)
    }
    if (legacy && !window.confirm('Xác nhận giá, hạn mức và kỳ thuê bao chính theo thỏa thuận đã có? Thời hạn hợp đồng được giữ nguyên.')) return
    void action.run(async () => saved(await api.organization<TenantContract>(path, { method: 'POST', body: legacy ? Object.fromEntries([...form].filter(([key]) => key !== 'file')) : form })))
  }
  return <AdminDialog title={legacy ? 'Xác nhận điều khoản hiện hữu' : contract ? `Gia hạn ${contract.number}` : 'Thêm hợp đồng'}
    className="contract-dialog" busy={action.busy} close={close} beforeClose={canClose}>
    <Feedback action={action} />
    <ContractForm legacy={legacy} contract={contract} plan={plan} busy={action.busy} cancel={dismiss} save={save} changed={() => setDirty(true)} />
  </AdminDialog>
}

function ContractForm({ contract, plan, busy, cancel, save, changed, legacy }: {
  legacy?: boolean; changed: () => void;
  contract?: TenantContract; plan: string; busy: boolean; cancel: () => void; save: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const file = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  void plan
  const [earliest] = useState(() => legacy ? contract?.startsOn ?? '' : contract ? new Date(Math.max(Date.parse(contract.endsOn) + 86400000,
    Date.parse(new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10)))).toISOString().slice(0, 10) : '')
  return (
    <form className="live-form admin-form" onChange={changed} onSubmit={save}>
      <fieldset disabled={busy}>
        <div className="ws-form-grid">
          {!contract && <Field name="number" label="Số hợp đồng" example="HD-2026-001" max={100} required />}
          <CommercialFields earliest={earliest} />
          <Field name="platformRepresentative" label="Đại diện PBL6" value={contract?.platformRepresentative} max={150} required />
          <Field name="vendorRepresentative" label="Đại diện doanh nghiệp" value={contract?.vendorRepresentative} max={150} required />
          <div className="ws-full contract-dates">
            <Field name="signedOn" label="Ngày ký" type="date" required />
          </div>
          <label className="ws-full">
            <span>Phạm vi dịch vụ<span className="admin-required" aria-hidden="true"> *</span></span>
            <textarea rows={3} name="scope" defaultValue={contract?.scope} maxLength={2000} required
              aria-describedby={!contract ? 'contract-scope-example' : undefined} />
            {!contract && <small id="contract-scope-example" className="admin-field-example"><strong>Ví dụ</strong> Quản lý bảo hành, bảo trì và hỗ trợ vận hành phần mềm.</small>}
          </label>
          <Field name="limits" label="Giới hạn đã thỏa thuận" value={contract?.limits} max={1000} />
          <Field name="support" label="Mức hỗ trợ" value={contract?.support} max={1000} />
          {contract && <div className="ws-full"><Field name="reason" label="Căn cứ gia hạn" max={1000} required /></div>}
        </div>
        <div className="contract-attachment">
          <div className="contract-file">
            <span>Bản hợp đồng</span>
            <input hidden ref={file} type="file" name="file" accept="application/pdf,.pdf"
              onChange={event => setFileName(event.currentTarget.files?.[0]?.name ?? '')} />
            <div className="contract-file-actions">
              <button type="button" className="ws-button ws-button--secondary" aria-describedby="contract-file-help"
                onClick={() => file.current?.click()}>
                <Paperclip size={15} aria-hidden="true" /> Chọn tệp PDF
              </button>
              <span className="admin-field-hint" role="status">{fileName || 'Chưa chọn tệp'}</span>
            </div>
            <small id="contract-file-help" className="admin-field-hint">Tùy chọn · Tối đa 2 MB.</small>
          </div>
        </div>
        <div className="ws-form-actions admin-form-actions">
          <button type="button" className="ws-button ws-button--secondary" onClick={cancel}>Hủy</button>
          <button type="submit" className="ws-button">{busy ? 'Đang lưu…' : contract ? 'Lưu gia hạn' : 'Lưu hợp đồng'}</button>
        </div>
      </fieldset>
    </form>
  )
}
