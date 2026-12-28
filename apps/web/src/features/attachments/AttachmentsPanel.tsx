import { useEffect, useState } from 'react'
import { ApiError, api } from '../../api/client'
import { getSessionGeneration, useSession } from '../../auth/session'
import type { Page } from '../../types/domain'

type Visibility = 'INTERNAL' | 'CUSTOMER'
type Attachment = {
  id: string
  uploadedBy?: string
  fileName: string
  mimeType: string
  sizeBytes: number
  visibility?: Visibility
  createdAt: string
}
type UploadTicket = {
  uploadId: string
  method: 'PUT'
  uploadUrl: string
  headers: Record<string, string>
  expiresAt: string
}
type Signature = { id: string; label: string; signer: string; date: string }
type Props = { title?: string; refreshKey?: number; canUpload?: boolean } & (
  | { kind: 'WORK_ORDER'; workOrderId: string; signatures?: Signature[] }
  | { kind: 'SERVICE_REPORT'; workOrderId: string }
  | { kind: 'MAINTENANCE_RESULT'; taskId: string; standalone?: boolean }
  | { kind: 'SERVICE_REQUEST_RESULT'; requestId: string; standalone?: boolean }
)

const maxBytes = 10 * 1024 * 1024
const mimeTypes = new Set(['image/jpeg', 'image/png', 'application/pdf'])

function apiMessage(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return error instanceof Error ? error.message : 'Không thể hoàn tất thao tác.'
  }
  switch (error.status) {
    case 401:
      return 'Phiên đăng nhập cần được làm mới. Hãy tải lại danh sách trước khi thử lại thao tác.'
    case 403:
      return 'Tài khoản không có quyền thực hiện thao tác này.'
    case 404:
      return 'Không tìm thấy Work Order, báo cáo hoặc tệp đính kèm.'
    case 409:
      return `Xung đột trạng thái (${error.code}). Tải lại dữ liệu trước khi thử lại.`
    case 413:
      return 'File vượt quá giới hạn 10 MiB.'
    case 415:
      return 'Chỉ hỗ trợ JPEG, PNG và PDF.'
    case 422:
      return 'Backend không xác minh được kích thước, loại file hoặc checksum.'
    default:
      return `${error.status} · ${error.message}`
  }
}

function listPath(props: Props, page: number) {
  const query = `?page=${page}&pageSize=20`
  if (props.kind === 'WORK_ORDER')
    return `/work-orders/${encodeURIComponent(props.workOrderId)}/attachments${query}`
  if (props.kind === 'SERVICE_REPORT')
    return `/work-orders/${encodeURIComponent(props.workOrderId)}/service-report/attachments${query}`
  if (props.kind === 'MAINTENANCE_RESULT')
    return `/maintenance-tasks/${encodeURIComponent(props.taskId)}/shared-attachments${query}`
  return `/service-requests/${encodeURIComponent(props.requestId)}/result/attachments${query}`
}

async function checksum(file: File): Promise<string> {
  if (!globalThis.crypto?.subtle)
    throw new Error('Trình duyệt không hỗ trợ tính SHA-256 an toàn.')
  const bytes = await file.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}
function expired(expiresAt: string) {
  const timestamp = Date.parse(expiresAt)
  return !Number.isFinite(timestamp) || timestamp <= Date.now()
}

function preparePath(props: Props) {
  if (props.kind === 'WORK_ORDER')
    return `/work-orders/${encodeURIComponent(props.workOrderId)}/attachment-uploads`
  if (props.kind === 'SERVICE_REPORT')
    return `/work-orders/${encodeURIComponent(props.workOrderId)}/service-report/attachment-uploads`
  return null
}

function SignaturePreview({
  signature,
  file,
}: {
  signature: Signature
  file: (url?: string) => React.ReactNode
}) {
  const [src, setSrc] = useState('')
  const [attempt, setAttempt] = useState(0)
  const { id, label, signer, date } = signature
  useEffect(() => {
    let active = true
    let objectUrl = ''
    const generation = getSessionGeneration()
    api
      .workorders<Blob>(`/attachments/${encodeURIComponent(id)}/preview`, { responseType: 'blob' })
      .then((blob) => {
        if (!active || generation !== getSessionGeneration()) return
        if (!['image/png', 'image/jpeg'].includes(blob.type)) throw new Error('Invalid image')
        objectUrl = URL.createObjectURL(blob)
        setSrc(objectUrl)
      })
      .catch(() => {
        if (active && generation === getSessionGeneration()) setSrc('error')
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [id, attempt])
  return (
    <figure className="sq-signature">
      <figcaption>
        <strong>{label}</strong>
        {signer && <span>{signer}</span>}
        {date && <small>{date}</small>}
      </figcaption>
      {src === 'error' ? (
        <div role="status">
          Không thể xem ảnh chữ ký.{' '}
          <button
            type="button"
            className="ws-text-link"
            onClick={() => {
              setSrc('')
              setAttempt((v) => v + 1)
            }}
          >
            Thử lại
          </button>
        </div>
      ) : src ? (
        <a href={src} target="_blank" rel="noreferrer" aria-label={`Mở ảnh gốc · ${label}`}>
          <img src={src} alt={label} onError={() => setSrc('error')} />
        </a>
      ) : (
        <span role="status">Đang tải chữ ký…</span>
      )}
      {file(src && src !== 'error' ? src : undefined)}
    </figure>
  )
}

export function AttachmentsPanel(props: Props) {
  const { profile } = useSession()
  const sessionGeneration = getSessionGeneration()
  const canManage = Boolean(profile?.roles.includes('SERVICE_MANAGER'))
  const mayUpload = props.canUpload && (
    profile?.roles.includes('TECHNICIAN') || (props.kind === 'SERVICE_REPORT' && canManage)
  )
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [listState, setListState] = useState<{ key: string; rows: Attachment[]; total: number; error: string }>(
    { key: '', rows: [], total: 0, error: '' },
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [errorGeneration, setErrorGeneration] = useState(-1)
  const [visibility, setVisibility] = useState<Visibility>('INTERNAL')
  const [pendingFinalize, setPendingFinalize] = useState<{
    uploadId: string
    idempotencyKey: string
    generation: number
  } | null>(null)
  const uploadPath = mayUpload ? preparePath(props) : null
  const [preview, setPreview] = useState<{ id: string; url: string; key: string } | null>(null)
  const isRequestResult = props.kind === 'SERVICE_REQUEST_RESULT'
  const path = listPath(props, page)
  const signatures = props.kind === 'WORK_ORDER' ? props.signatures : undefined
  const queryKey = `${path}:${props.refreshKey}:revision-${revision}:session-${sessionGeneration}`
  const listLoading = listState.key !== queryKey
  const rows = listLoading ? [] : listState.rows
  const total = listLoading ? 0 : listState.total

  useEffect(() => {
    let active = true
    const request = isRequestResult
      ? api.requestsLive<Page<Attachment>>(path)
      : api.workorders<Page<Attachment>>(path)
    request.then((result) => {
      if (active) {
        setListState({ key: queryKey, rows: result.items, total: result.total, error: '' })
      }
    }, (cause: unknown) => {
      if (active) {
        setListState({ key: queryKey, rows: [], total: 0, error: apiMessage(cause) })
      }
    })
    return () => { active = false }
  }, [path, isRequestResult, queryKey])

  async function upload(file?: File) {
    if (!file || pendingFinalize?.generation === getSessionGeneration()) return
    const path = uploadPath
    if (!path) return
    if (!mimeTypes.has(file.type)) {
      reportError('Chỉ hỗ trợ JPEG, PNG và PDF.')
      return
    }
    if (file.size < 1 || file.size > maxBytes) {
      reportError('Kích thước file phải từ 1 byte đến 10 MiB.')
      return
    }

    const uploadGeneration = getSessionGeneration()
    setBusy(true)
    setError('')
    setErrorGeneration(uploadGeneration)
    let ticket: UploadTicket | undefined
    let putSucceeded = false
    let finalizeKey: string | undefined
    try {
      ticket = await api.workorders<UploadTicket>(path, {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: {
          fileName: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          checksumSha256: await checksum(file),
          visibility,
        },
      })
      if (getSessionGeneration() !== uploadGeneration)
        throw new ApiError(409, 'SESSION_CHANGED', 'Phiên đăng nhập đã thay đổi.')
      const signedUrl = new URL(ticket.uploadUrl)
      if (
        ticket.method !== 'PUT' ||
        !['http:', 'https:'].includes(signedUrl.protocol) ||
        signedUrl.username ||
        signedUrl.password ||
        expired(ticket.expiresAt) ||
        Object.keys(ticket.headers).some((name) => name.toLowerCase() === 'authorization')
      ) {
        throw new Error('Backend trả về upload ticket không hợp lệ hoặc đã hết hạn.')
      }

      const response = await fetch(ticket.uploadUrl, {
        method: ticket.method,
        headers: ticket.headers,
        body: file,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      })
      if (!response.ok) throw new Error(`MinIO PUT thất bại: HTTP ${response.status}.`)
      putSucceeded = true
      if (getSessionGeneration() !== uploadGeneration)
        throw new ApiError(409, 'SESSION_CHANGED', 'Phiên đăng nhập đã thay đổi.')

      finalizeKey = crypto.randomUUID()
      await api.workorders<Attachment>(
        `/attachment-uploads/${encodeURIComponent(ticket.uploadId)}/complete`,
        {
          method: 'POST',
          headers: { 'Idempotency-Key': finalizeKey },
          body: {},
        },
      )
      if (getSessionGeneration() !== uploadGeneration) return
      setPendingFinalize(null)
      setVisibility('INTERNAL')
      setRevision((value) => value + 1)
    } catch (cause) {
      if (getSessionGeneration() !== uploadGeneration) return
      let cleanupFailure: unknown
      if (ticket && !putSucceeded) {
        try {
          await api.workorders<void>(
            `/attachment-uploads/${encodeURIComponent(ticket.uploadId)}`,
            { method: 'DELETE' },
          )
        } catch (abortError) {
          cleanupFailure = abortError
        }
      }
      if (getSessionGeneration() !== uploadGeneration) return
      if (ticket && putSucceeded && finalizeKey)
        setPendingFinalize({ uploadId: ticket.uploadId, idempotencyKey: finalizeKey, generation: uploadGeneration })
      const failure = putSucceeded
        ? `PUT đã hoàn tất nhưng finalize chưa được xác nhận. Dùng “Kiểm tra và lưu tệp lại” cùng operation hoặc dọn upload. ${apiMessage(cause)}`
        : apiMessage(cause)
      setError(cleanupFailure
        ? `${failure} Hủy tệp đang chờ tạm cũng thất bại: ${apiMessage(cleanupFailure)}`
        : failure)
      setErrorGeneration(uploadGeneration)
    } finally {
      setBusy(false)
    }
  }

  async function retryFinalize() {
    if (!pendingFinalize || pendingFinalize.generation !== getSessionGeneration()) return
    const operation = pendingFinalize
    setBusy(true)
    setError('')
    try {
      await api.workorders<Attachment>(
        `/attachment-uploads/${encodeURIComponent(operation.uploadId)}/complete`,
        {
          method: 'POST',
          headers: { 'Idempotency-Key': operation.idempotencyKey },
          body: {},
        },
      )
      if (getSessionGeneration() !== operation.generation) return
      setPendingFinalize(null)
      setVisibility('INTERNAL')
      setRevision((value) => value + 1)
    } catch (cause) {
      if (getSessionGeneration() !== operation.generation) return
      setError(`${apiMessage(cause)} Có thể thử lại cùng operation hoặc dọn upload.`)
      setErrorGeneration(operation.generation)
      if (cause instanceof ApiError && cause.status === 409) setRevision((value) => value + 1)
    } finally {
      setBusy(false)
    }
  }

  async function deletePendingUpload() {
    if (!pendingFinalize || pendingFinalize.generation !== getSessionGeneration()) return
    const operation = pendingFinalize
    setBusy(true)
    setError('')
    try {
      await api.workorders<void>(
        `/attachment-uploads/${encodeURIComponent(operation.uploadId)}`,
        { method: 'DELETE' },
      )
      if (getSessionGeneration() !== operation.generation) return
      setPendingFinalize(null)
      setVisibility('INTERNAL')
      setRevision((value) => value + 1)
    } catch (cause) {
      if (getSessionGeneration() !== operation.generation) return
      setError(`${apiMessage(cause)} Nếu finalize đã commit, tải lại danh sách tệp.`)
      setErrorGeneration(operation.generation)
      if (cause instanceof ApiError && cause.status === 409) setRevision((value) => value + 1)
    } finally {
      setBusy(false)
    }
  }

  async function download(attachmentId: string, view = false) {
    const operationGeneration = getSessionGeneration()
    setBusy(true)
    setError('')
    setErrorGeneration(operationGeneration)
    try {
      const path = props.kind === 'SERVICE_REQUEST_RESULT'
        ? `/service-requests/${encodeURIComponent(props.requestId)}/result/attachments/${encodeURIComponent(attachmentId)}/download`
        : props.kind === 'MAINTENANCE_RESULT'
          ? `/maintenance-tasks/${encodeURIComponent(props.taskId)}/shared-attachments/${encodeURIComponent(attachmentId)}/download`
          : `/attachments/${encodeURIComponent(attachmentId)}/download`
      const ticket = props.kind === 'SERVICE_REQUEST_RESULT'
        ? await api.requestsLive<{ downloadUrl: string; expiresAt: string }>(path)
        : await api.workorders<{ downloadUrl: string; expiresAt: string }>(path)
      if (getSessionGeneration() !== operationGeneration)
        throw new ApiError(409, 'SESSION_CHANGED', 'Phiên đăng nhập đã thay đổi.')
      const url = new URL(ticket.downloadUrl)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        expired(ticket.expiresAt)) {
        throw new Error('Download ticket không hợp lệ hoặc đã hết hạn.')
      }
      if (view) setPreview({ id: attachmentId, url: url.href, key: queryKey })
      else window.location.assign(ticket.downloadUrl)
    } catch (cause) {
      setError(apiMessage(cause))
      setErrorGeneration(operationGeneration)
    } finally {
      setBusy(false)
    }
  }

  async function changeAttachment(attachmentId: string, method: 'PATCH' | 'DELETE', body?: unknown) {
    const operationGeneration = getSessionGeneration()
    setBusy(true)
    setError('')
    setErrorGeneration(operationGeneration)
    try {
      await api.workorders<void>(`/attachments/${encodeURIComponent(attachmentId)}`, { method, body })
      if (getSessionGeneration() !== operationGeneration) return
      setRevision((value) => value + 1)
    } catch (cause) {
      if (getSessionGeneration() !== operationGeneration) return
      setError(apiMessage(cause))
      setErrorGeneration(operationGeneration)
      if (cause instanceof ApiError && cause.status === 409) setRevision((value) => value + 1)
    } finally {
      setBusy(false)
    }
  }

  function reportError(message: string) {
    setError(message)
    setErrorGeneration(getSessionGeneration())
  }

  function imagePreview(row: Attachment) {
    if (row.mimeType !== 'image/jpeg' && row.mimeType !== 'image/png') return null
    const open = preview?.key === queryKey && preview.id === row.id
    return <>
      <button type="button" className="ws-button ws-button--secondary" disabled={busy}
        aria-expanded={open} onClick={() => open ? setPreview(null) : void download(row.id, true)}>
        {open ? 'Đóng ảnh' : 'Xem ảnh'}
      </button>
      {open && <img className="shared-file-preview" alt={row.fileName} src={preview.url}
        referrerPolicy="no-referrer" onError={() => { setPreview(null); reportError('Không tải được ảnh. Vui lòng thử lại.') }} />}
    </>
  }

  if (isRequestResult || props.kind === 'MAINTENANCE_RESULT') {
    const title = isRequestResult ? 'Tệp kết quả dịch vụ' : 'Ảnh và tệp được chia sẻ'
    if (listLoading || (!listState.error && !rows.length && page === 1)) return null
    return <section className={props.standalone ? 'sd-card request-result-attachments' : 'request-result-attachments'} aria-label={title}>
      <h3>{title}</h3>
      {error && errorGeneration === sessionGeneration && <p role="alert">{error}</p>}
      {listState.error ? <p role="alert">{listState.error} <button type="button" onClick={() => setRevision(value => value + 1)}>Thử lại</button></p>
        : <ul>{rows.map(row => <li key={row.id} className="shared-file-row">
          <span>{row.fileName}<small>{row.mimeType.split('/')[1]?.toUpperCase()} · {Math.ceil(row.sizeBytes / 1024)} KB</small></span>
          {imagePreview(row)}
          <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={() => void download(row.id)}>Tải xuống</button>
        </li>)}</ul>}
      {(page > 1 || total > 20) && <div className="registration-pagination">
        <button disabled={page <= 1 || busy} onClick={() => setPage(value => value - 1)}>Trước</button>
        <span>Trang {page} · {total} tệp</span>
        <button disabled={page * 20 >= total || busy} onClick={() => setPage(value => value + 1)}>Sau</button>
      </div>}
    </section>
  }

  const editor = (
    <div className="m2-editor">
      <fieldset className="file-audience" disabled={busy || pendingFinalize?.generation === sessionGeneration}>
        <legend>Ai có thể xem tệp này?</legend>
        {(['INTERNAL', 'CUSTOMER'] as const).map(option => (
          <button key={option} type="button" aria-pressed={visibility === option}
            onClick={() => setVisibility(option)}>
            {option === 'INTERNAL' ? 'Chỉ nội bộ' : 'Nội bộ và khách hàng'}
          </button>
        ))}
        <p>{visibility === 'INTERNAL'
          ? 'Chỉ nhân viên có quyền xem hồ sơ được xem tệp này.'
          : 'Khách hàng có quyền xem hồ sơ sẽ thấy tên tệp và có thể tải xuống ngay sau khi lưu.'}</p>
      </fieldset>
      <label>
        Chọn tệp
        <input
          type="file"
          accept="image/jpeg,image/png,application/pdf"
          disabled={busy || pendingFinalize?.generation === sessionGeneration}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            void upload(file)
          }}
        />
      </label>
      <p>Chọn tệp để tải lên ngay. Hỗ trợ JPEG, PNG hoặc PDF tối đa 10 MB.</p>
      {pendingFinalize?.generation === sessionGeneration && (
        <div role="status">
          Tệp đã tải lên đang chờ xác nhận lưu vào hồ sơ.
          <button disabled={busy} onClick={() => void retryFinalize()}>
            Kiểm tra và lưu tệp lại
          </button>
          <button disabled={busy} onClick={() => void deletePendingUpload()}>
            Hủy tệp đang chờ
          </button>
        </div>
      )}
    </div>
  )
  const otherFiles = rows.filter((row) => !signatures?.some((sig) => sig.id === row.id))
  function renderFile(row: Attachment, url?: string) {
    return (
      <li key={row.id}>
        <span>
          <strong>{row.fileName}</strong> · {row.mimeType} · {row.sizeBytes} byte
          {row.visibility ? ` · ${row.visibility === 'CUSTOMER' ? 'Nội bộ và khách hàng' : 'Chỉ nội bộ'}` : ''}
        </span>
        <span className="file-actions">
          {!url && imagePreview(row)}
          {url ? (
            <a className="ws-text-link" href={url} download={row.fileName}>
              Tải xuống
            </a>
          ) : (
            <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={() => void download(row.id)}>
              Tải xuống
            </button>
          )}
          {canManage && (
            <>
              <button type="button" className="ws-button ws-button--secondary"
                disabled={busy}
                onClick={() =>
                  void changeAttachment(row.id, 'PATCH', {
                    visibility: row.visibility === 'CUSTOMER' ? 'INTERNAL' : 'CUSTOMER',
                  })
                }
              >
                {row.visibility === 'CUSTOMER' ? 'Chuyển về nội bộ' : 'Chia sẻ với khách hàng'}
              </button>
            </>
          )}
          {mayUpload && (canManage || row.uploadedBy === profile?.id) && (
            <button type="button" className="ws-button ws-button--secondary"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Xóa tệp "${row.fileName}"?`)) void changeAttachment(row.id, 'DELETE')
              }}
            >
              Xóa
            </button>
          )}
        </span>
      </li>
    )
  }

  return (
    <>
      {signatures && signatures.length > 0 && (
        <section className="sq-signatures" aria-label="Chữ ký tại hiện trường">
          {signatures.map((signature) => (
            <SignaturePreview
              key={`${signature.label}:${signature.id}:${sessionGeneration}:${props.refreshKey}:${revision}`}
              signature={signature}
              file={(url) => {
                const row = rows.find((item) => item.id === signature.id)
                if (!row) return null
                return (
                  <details className="sq-signature-file">
                    <summary>
                      Tệp gốc
                      {row.visibility ? (row.visibility === 'CUSTOMER' ? ' · Nội bộ và khách hàng' : ' · Chỉ nội bộ') : ''}
                    </summary>
                    <ul className="m2-linked-list">{renderFile(row, url)}</ul>
                  </details>
                )
              }}
            />
          ))}
        </section>
      )}
      <section className="m1-card m1-section-card">
        <div className="m1-section-header">
          <h2>{props.title ?? 'Tệp đính kèm'}</h2>
        </div>
        <div className="m1-section-body">
          {error && errorGeneration === sessionGeneration && (
            <p className="m1-error" role="alert">
              {error}
            </p>
          )}
          {uploadPath &&
            (props.title ? (
              <details className="sq-upload" open={Boolean(pendingFinalize)}>
                <summary>Thêm tệp</summary>
                {editor}
              </details>
            ) : (
              editor
            ))}
          {listLoading ? (
            <p role="status">Đang tải tệp…</p>
          ) : listState.error ? (
            <p role="alert" className="m1-error">
              {listState.error}
            </p>
          ) : otherFiles.length === 0 ? (
            <p>
              {rows.length
                ? 'Các tệp chữ ký nằm trong thẻ tương ứng ở trên.'
                : 'Chưa có tệp đính kèm.'}
            </p>
          ) : (
            <ul className="m2-linked-list">{otherFiles.map((row) => renderFile(row))}</ul>
          )}
          {!listLoading && !listState.error && total > 20 && (
            <div className="registration-pagination">
              <button disabled={page <= 1 || busy} onClick={() => setPage((value) => value - 1)}>
                Trước
              </button>
              <span>
                Trang {page} · {total} tệp
              </span>
              <button disabled={page * 20 >= total || busy} onClick={() => setPage((value) => value + 1)}>
                Sau
              </button>
            </div>
          )}
        </div>
      </section>
    </>
  )
}
