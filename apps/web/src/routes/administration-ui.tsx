import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react'
import { X } from 'lucide-react'
import type { useMutation } from './administration-form'
import { PageTitle, type PageTitleBack } from '../components/PageTitle'
import './live-administration.css'

export function Screen({
  title,
  description,
  children,
  actions,
  back,
}: {
  title: string
  description?: string
  children: ReactNode
  actions?: ReactNode
  back?: PageTitleBack
}) {
  return (
    <div className="live-admin">
      <header className="m1-header page-title-header">
        <PageTitle title={title} back={back} />
        {actions && <div className="ws-actions page-title-actions">{actions}</div>}
        {description && <p className="page-title-description">{description}</p>}
      </header>
      {children}
    </div>
  )
}
export function State({
  loading,
  error,
  retry,
}: {
  loading: boolean
  error: string
  retry?: () => void
}) {
  return loading ? (
    <p role="status">Đang tải dữ liệu…</p>
  ) : error ? (
    <div className="m1-error" role="alert">
      {error}
      {retry && <button onClick={retry}>Thử lại</button>}
    </div>
  ) : null
}
export function AdminDialog({ title, children, close, busy = false, className, beforeClose, description, dialogRef }: {
  beforeClose?: () => boolean
  description?: string
  dialogRef?: RefObject<HTMLDialogElement | null>
  title: string
  children: ReactNode
  close: () => void
  busy?: boolean
  className?: string
}) {
  const internalRef = useRef<HTMLDialogElement>(null)
  const dialog = dialogRef ?? internalRef
  const titleId = useId()
  const descriptionId = useId()
  useEffect(() => {
    if (dialogRef) return
    const element = internalRef.current
    if (element && !element.open) element.showModal()
  }, [dialogRef])
  return (
    <dialog
      ref={dialog}
      className={['registration-modal-card', 'admin-dialog', className].filter(Boolean).join(' ')}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={event => { if (busy || (beforeClose && !beforeClose())) event.preventDefault() }}
      onClose={close}
    >
      <header className="registration-modal-header">
        {description ? (
          <div>
            <h2 id={titleId}>{title}</h2>
            <p id={descriptionId} className="admin-dialog-context">{description}</p>
          </div>
        ) : <h2 id={titleId}>{title}</h2>}
        <button type="button" className="registration-modal-close" disabled={busy} aria-label="Đóng"
          onClick={() => { if (!beforeClose || beforeClose()) dialog.current?.close() }}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      {children}
    </dialog>
  )
}
export function Pager({
  page,
  total,
  change,
}: {
  page: number
  total: number
  change: (page: number) => void
}) {
  return (
    <div className="live-pagination">
      <span>
        Trang {page} · {total} kết quả
      </span>
      <button disabled={page <= 1} onClick={() => change(page - 1)}>
        Trước
      </button>
      <button disabled={page * 20 >= total} onClick={() => change(page + 1)}>
        Sau
      </button>
    </div>
  )
}
export function AccountIdentity({ name, email, children }: { name: string; email: string; children?: ReactNode }) {
  const initials = name.trim().split(/\s+/).slice(-2).map(word => word.charAt(0).toUpperCase()).join('')
  return <div className="admin-account-identity">
    <span className="workshop-initials" aria-hidden="true">{initials}</span>
    <div className="admin-row-content">
      <strong>{name}</strong>
      <small>{email}</small>
      {children}
    </div>
  </div>
}

export function Field({
  name,
  label,
  value,
  required = false,
  max = 200,
  type = 'text',
  pattern,
  placeholder,
  hint,
  example,
  readOnly,
  onChange,
  className,
}: {
  name: string
  label: string
  value?: string | null
  required?: boolean
  max?: number
  type?: string
  pattern?: string
  placeholder?: string
  hint?: string
  example?: string
  readOnly?: boolean
  onChange?: (value: string) => void
  className?: string
}) {
  const labelId = useId()
  const helpId = `${labelId}-help`
  const controlled = readOnly || !!onChange
  return (
    <label className={className}>
      <span id={labelId}>{label}{required && <span className="admin-required" aria-hidden="true"> *</span>}</span>
      <input
        name={name}
        value={controlled ? value ?? '' : undefined}
        defaultValue={controlled ? undefined : value ?? ''}
        onChange={onChange ? event => onChange(event.target.value) : undefined}
        readOnly={readOnly}
        required={required}
        maxLength={max}
        type={type}
        pattern={pattern}
        placeholder={placeholder}
        aria-labelledby={labelId}
        aria-describedby={hint || example ? helpId : undefined}
        title={readOnly && value ? value : undefined}
      />
      {(hint || example) && <span id={helpId} className="admin-field-help">
        {example && <small className="admin-field-example"><strong>Ví dụ</strong> {example}</small>}
        {hint && <small className="admin-field-hint">{hint}</small>}
      </span>}
    </label>
  )
}
export function Feedback({ action }: { action: ReturnType<typeof useMutation> }) {
  return (
    <>
      {action.error && (
        <p className="m1-error" role="alert">
          {action.error}
        </p>
      )}
      {action.message && (
        <p className="live-success" role="status">
          {action.message}
        </p>
      )}
    </>
  )
}
