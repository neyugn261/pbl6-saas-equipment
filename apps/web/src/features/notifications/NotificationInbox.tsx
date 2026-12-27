import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { ArrowRight, Bell } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { ApiError, api } from '../../api/client'
import { getSessionGeneration, useSession } from '../../auth/session'
import type { Page } from '../../types/domain'
import { hideTechnicalIds, recordLabel } from '../../display-names'
import { formatDate, useWorkspaceData } from '../workspace/workspace-data'
import { PageHeading, Pagination } from '../workspace/WorkspaceUI'
import { listPlatformNotifications, markPlatformNotificationRead } from './platform-notifications'
import { invalidatePlatformCache } from '../../api/platform-cache'
import './notifications.css'

type Notification = {
  id: string
  eventType: string
  title: string
  body: string
  resourceType: 'ISSUE_REPORT' | 'SERVICE_REQUEST' | 'WORK_ORDER' | 'EQUIPMENT' | 'STOCK' | 'EQUIPMENT_HANDOVER' | 'CUSTOMER_SITES' | 'CUSTOMER_ACCOUNT' | 'MODEL_CATALOGUE' | 'WAREHOUSE_SUPPORT' | 'RESTOCK' | null
  resourceId: string | null
  link?: { to: string; label: string; category: string }
  createdAt: string
  readAt: string | null
}
type ReadFilter = 'ALL' | 'UNREAD' | 'READ'
const changedEvent = 'pbl6:notifications-changed'
const previewLimit = 5
const readFilters: { value: ReadFilter; label: string }[] = [
  { value: 'ALL', label: 'Tất cả' },
  { value: 'UNREAD', label: 'Chưa đọc' },
  { value: 'READ', label: 'Đã đọc' },
]

const legacyTitles: Record<string, string> = {
  'Work order created': 'Lệnh công việc mới',
  'Work order completed': 'Lệnh công việc hoàn tất',
  'Service request updated': 'Cập nhật yêu cầu dịch vụ',
  'New service request': 'Yêu cầu dịch vụ mới',
}

const legacyStatuses: Record<string, string> = {
  new: 'mới', reviewing: 'đang thẩm định', accepted: 'đã tiếp nhận',
  processing: 'đang xử lý', resolved: 'đã có kết quả', closed: 'đã đóng',
  cancelled: 'đã hủy', rejected: 'đã từ chối',
}

function displayCopy(item: Notification) {
  const title = legacyTitles[item.title.trim()] ?? item.title
  const body = item.body.trim()
  const created = /^(WO-[\w-]+) was created\.?$/i.exec(body)
  const completed = /^(WO-[\w-]+) was completed \((resolved|unresolved|partially_resolved)\)\.?$/i.exec(body)
  const requestCreated = /^(SR-[\w-]+) was created\.?$/i.exec(body)
  const requestStatus = /^(SR-[\w-]+) is now ([a-z_]+)\.?$/i.exec(body)
  let localizedBody = body
  if (created) localizedBody = `Lệnh ${created[1]} đã được tạo.`
  else if (completed) localizedBody = `Lệnh ${completed[1]} đã hoàn tất (${({ resolved: 'đã xử lý', unresolved: 'chưa xử lý được', partially_resolved: 'xử lý một phần' } as Record<string, string>)[completed[2].toLowerCase()]}).`
  else if (requestCreated) localizedBody = `Yêu cầu ${requestCreated[1]} đã được tạo.`
  else if (requestStatus && legacyStatuses[requestStatus[2].toLowerCase()]) localizedBody = `Yêu cầu ${requestStatus[1]} ${legacyStatuses[requestStatus[2].toLowerCase()]}.`
  return { title: hideTechnicalIds(title), body: hideTechnicalIds(localizedBody, 'hồ sơ liên quan') }
}

function errorText(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Phiên đăng nhập đã hết hạn. Đăng nhập lại để xem thông báo.'
    if (error.status === 403) return 'Tài khoản hiện không có quyền xem thông báo.'
    if (error.status === 404) return 'Thông báo không còn tồn tại trong phạm vi tài khoản.'
    return `${error.status} · ${error.message}`
  }
  return error instanceof Error ? error.message : 'Không thể tải thông báo.'
}

function resourcePath(item: Notification, customer: boolean): string | null {
  if (item.link) return item.link.to
  if (!item.resourceId) return null
  if (item.resourceType === 'MODEL_CATALOGUE') return customer ? null : '/dashboard?tab=model-setup'
  if (item.resourceType === 'EQUIPMENT_HANDOVER') return customer ? '/portal/equipment' : '/app/equipment'
  if (item.resourceType === 'CUSTOMER_SITES') return customer ? null : `/app/customers/${item.resourceId}#section=sites`
  if (item.resourceType === 'CUSTOMER_ACCOUNT') return customer ? null : `/app/organization/customers/${item.resourceId}/representative?source=import`
  if(item.resourceType==='ISSUE_REPORT')return '/portal/issues?id='+item.resourceId
  if (item.resourceType === 'SERVICE_REQUEST') return `${customer ? '/portal/requests' : '/app/service-requests'}/${item.resourceId}`
  if (item.resourceType === 'WORK_ORDER') return customer ? null : `/app/work-orders/${item.resourceId}`
  if (item.resourceType === 'EQUIPMENT') return `${customer ? '/portal/equipment' : '/app/equipment'}/${item.resourceId}`
  if (item.resourceType === 'RESTOCK') return customer ? null : `/app/inventory/warehouses/${encodeURIComponent(item.resourceId)}?tab=restock`
  if (item.resourceType === 'WAREHOUSE_SUPPORT') return customer ? null : `/app/inventory/warehouses?tab=support&documentId=${encodeURIComponent(item.resourceId)}`
  if (item.resourceType === 'STOCK') return customer ? null : '/app/inventory/warehouses'
  return null
}

const resourceLabel: Record<NonNullable<Notification['resourceType']>, string> = {
  RESTOCK: 'Đề xuất bổ sung',
  WAREHOUSE_SUPPORT: 'Hỗ trợ liên kho',
  MODEL_CATALOGUE: 'Model cần gói bảo trì',
  CUSTOMER_SITES: 'Cơ sở khách hàng',
  CUSTOMER_ACCOUNT: 'Tài khoản đại diện',
  ISSUE_REPORT:'Báo lỗi nội bộ',
  SERVICE_REQUEST: 'Yêu cầu dịch vụ',
  WORK_ORDER: 'Lệnh công việc',
  EQUIPMENT: 'Thiết bị',
  STOCK: 'Tồn kho',
  EQUIPMENT_HANDOVER: 'Hồ sơ bàn giao',
}

type Reference = {
  requestNo?: string
  workOrderNo?: string
  equipmentId?: string
  assetCode?: string
  displayName?: string | null
  title?: string
}

function NotificationResourceLink({ item, path, fallback }: { item: Notification; path: string; fallback: string }) {
  const id = encodeURIComponent(item.resourceId ?? '')
  const request = item.resourceType === 'SERVICE_REQUEST'
  const order = item.resourceType === 'WORK_ORDER'
  const source = useWorkspaceData<Reference>(
    order ? 'workorders' : 'requestsLive',
    order ? `/work-orders/${id}` : request ? `/service-requests/${id}` : null,
  ).data
  const equipmentId = item.resourceType === 'EQUIPMENT' ? item.resourceId : source?.equipmentId
  const equipment = useWorkspaceData<Reference>(
    'assetM2', equipmentId ? `/equipment/${encodeURIComponent(equipmentId)}` : null,
  ).data
  const label = recordLabel(
    source?.requestNo ?? source?.workOrderNo ?? equipment?.assetCode,
    equipment?.displayName ?? source?.title,
    `Mở ${fallback.toLocaleLowerCase('vi')}`,
  )
  return <Link to={path}>{label}</Link>
}

function loadNotificationPage(path: string, platformUserId?: string): Promise<Page<Notification>> {
  return platformUserId ? listPlatformNotifications(platformUserId, path) : api.notifications<Page<Notification>>(path)
}

function useNotificationPage(path: string | null, revision: number, platformUserId?: string, onLoaded?: (result: Page<Notification>) => void) {
  const generation = getSessionGeneration()
  const key = `${generation}:${revision}:${platformUserId ?? ''}:${path}`
  const [state, setState] = useState<{ key: string; result: Page<Notification> | null; error: string }>({
    key: '', result: null, error: '',
  })

  useEffect(() => {
    if (!path) return
    let active = true
    loadNotificationPage(path, platformUserId).then(
      result => {
        if (!active || generation !== getSessionGeneration()) return
        setState({ key, result, error: '' })
        onLoaded?.(result)
      },
      cause => { if (active && generation === getSessionGeneration()) setState({ key, result: null, error: errorText(cause) }) },
    )
    return () => { active = false }
  }, [path, key, generation, platformUserId, onLoaded])

  return path && state.key === key
    ? { loading: false, result: state.result, error: state.error }
    : { loading: path !== null, result: null, error: '' }
}

export function NotificationInbox() {
  const { profile } = useSession()
  const customer = profile?.userType === 'CUSTOMER'
  const platformUserId = profile?.userType === 'PLATFORM_STAFF' ? profile.id : undefined
  const sessionGeneration = getSessionGeneration()
  const [filter, setFilter] = useState<ReadFilter>('ALL')
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [actionError, setActionError] = useState<{ generation: number; message: string } | null>(null)
  const [busyId, setBusyId] = useState('')
  const pendingRead = useRef(false)
  const { loading, result, error } = useNotificationPage(`?page=${page}&pageSize=20&readStatus=${filter}`, revision, platformUserId)

  async function markRead(id: string) {
    if (pendingRead.current) return
    pendingRead.current = true
    const operationGeneration = getSessionGeneration()
    setBusyId(id)
    setActionError(null)
    try {
      if (platformUserId) markPlatformNotificationRead(platformUserId, id)
      else await api.notifications<Notification>(`/${encodeURIComponent(id)}/read`, { method: 'PATCH' })
      if (getSessionGeneration() !== operationGeneration) return
      setRevision((value) => value + 1)
      window.dispatchEvent(new Event(changedEvent))
    } catch (cause) {
      if (getSessionGeneration() !== operationGeneration) return
      setActionError({ generation: operationGeneration, message: errorText(cause) })
      if (cause instanceof ApiError && cause.status === 409) setRevision((value) => value + 1)
    } finally {
      pendingRead.current = false
      setBusyId('')
    }
  }

  return (
    <div className="ws-page notification-inbox">
      <PageHeading title="Thông báo" />
      <section className="ws-card notification-inbox-card" aria-label="Danh sách thông báo">
        <div className="ws-toolbar notification-inbox-toolbar">
          <div className="notification-filters" role="group" aria-label="Lọc thông báo">
            {readFilters.map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={filter === value}
                onClick={() => { setFilter(value); setPage(1) }}>{label}</button>
            ))}
          </div>
          {result && <span>{result.total} thông báo</span>}
        </div>
        {actionError?.generation === sessionGeneration && <p className="notification-list-state m1-error" role="alert">{actionError.message}</p>}
        {loading && <p className="notification-list-state" role="status">Đang tải thông báo…</p>}
        {error && <div className="notification-list-state" role="alert">
          <p>{error}</p>
          <button type="button" className="ws-button ws-button--secondary" onClick={() => { invalidatePlatformCache(); setRevision(value => value + 1) }}>Thử tải lại</button>
        </div>}
        {result && (result.items.length ? (
          <ul className="notification-inbox-list">
            {result.items.map(item => {
              const path = resourcePath(item, customer)
              const label = item.resourceType ? resourceLabel[item.resourceType] : 'Hồ sơ liên quan'
              const { title, body } = displayCopy(item)
              return (
                <li key={item.id} className="notification-row" data-unread={!item.readAt || undefined}>
                  <span className="notification-row-icon" aria-hidden="true"><Bell size={17} /></span>
                  <div className="notification-row-content">
                    <div className="notification-row-meta">
                      {(item.link || item.resourceType) && <span>{item.link?.category ?? label}</span>}
                      <time dateTime={item.createdAt}>{formatDate(item.createdAt, true)}</time>
                    </div>
                    <strong>{title}</strong>
                    {body && <p>{body}</p>}
                    {item.link ? <Link to={item.link.to}>{item.link.label}</Link>
                      : path && <NotificationResourceLink item={item} path={path} fallback={label} />}
                  </div>
                  <div className="notification-row-actions">
                    {item.readAt ? <span>Đã đọc</span> : (
                      <button type="button" className="ws-button ws-button--secondary" disabled={Boolean(busyId)}
                        onClick={() => void markRead(item.id)}>
                        {busyId === item.id ? 'Đang cập nhật…' : 'Đánh dấu đã đọc'}
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        ) : <p className="notification-list-state">{filter === 'ALL' ? 'Bạn chưa có thông báo.' : 'Không có thông báo trong bộ lọc này.'}</p>)}
        {result && (page > 1 || result.total > result.pageSize) && (
          <Pagination page={page} pageSize={result.pageSize} total={result.total} onChange={setPage} />
        )}
      </section>
    </div>
  )
}

function savedSeenAt(storageKey: string) {
  try {
    const value = Number(localStorage.getItem(storageKey))
    return Number.isSafeInteger(value) && value > 0 && value < 8.64e15 ? value : 0
  } catch {
    return 0
  }
}

export function NotificationBell({ href }: { href: string }) {
  const { profile } = useSession()
  const platformUserId = profile?.userType === 'PLATFORM_STAFF' ? profile.id : undefined
  const sessionGeneration = getSessionGeneration()
  const location = useLocation()
  const viewKey = `${sessionGeneration}:${location.key}`
  const storageKey = `pbl6.notifications.seen.${profile?.tenantId}.${profile?.customerId}.${profile?.id}`
  const panelId = useId()
  const container = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [openAt, setOpenAt] = useState<string | null>(null)
  const open = openAt === viewKey
  const [revision, setRevision] = useState(0)
  const [seen, setSeen] = useState({ storageKey: '', at: 0 })
  const seenAt = seen.storageKey === storageKey ? seen.at : 0
  const countKey = `${sessionGeneration}:${storageKey}:${seenAt}`
  const [badge, setBadge] = useState<{ key: string; count: number | null; error: string }>({ key: '', count: null, error: '' })
  const acknowledgePreview = useCallback((result: Page<Notification>) => {
    const latest = Date.parse(result.items[0]?.createdAt ?? '')
    if (!Number.isFinite(latest)) return
    const at = Math.max(latest, savedSeenAt(storageKey))
    setSeen(previous => previous.storageKey === storageKey && previous.at >= at ? previous : { storageKey, at })
    try {
      localStorage.setItem(storageKey, String(at))
    } catch {
      // The current tab still remembers the last preview.
    }
  }, [storageKey])
  const preview = useNotificationPage(
    open ? `?page=1&pageSize=${previewLimit}&readStatus=ALL` : null, revision, platformUserId, acknowledgePreview,
  )

  useEffect(() => {
    let active = true
    let requestId = 0
    const update = () => {
      const id = ++requestId
      const after = Math.max(seenAt, savedSeenAt(storageKey))
      const request = after || platformUserId
        ? loadNotificationPage(
          `?page=1&pageSize=1&readStatus=UNREAD${after ? `&createdFrom=${encodeURIComponent(new Date(after + 1).toISOString())}` : ''}`,
          platformUserId,
        ).then(value => value.total)
        : api.notifications<{ unreadCount: number }>('/unread-count').then(value => value.unreadCount)
      request.then(
        count => { if (active && id === requestId) setBadge({ key: countKey, count, error: '' }) },
        cause => { if (active && id === requestId) setBadge({ key: countKey, count: null, error: errorText(cause) }) },
      )
    }
    const onChanged = () => {
      update()
      setRevision(value => value + 1)
    }
    update()
    window.addEventListener(changedEvent, onChanged)
    window.addEventListener('focus', update)
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      update()
      if (open) setRevision(value => value + 1)
    }, platformUserId ? 30_000 : 10_000)
    return () => {
      active = false
      window.removeEventListener(changedEvent, onChanged)
      window.removeEventListener('focus', update)
      window.clearInterval(timer)
    }
  }, [countKey, platformUserId, seenAt, storageKey, open])

  useEffect(() => {
    if (!open) return
    const dismissOutside = (event: PointerEvent) => {
      if (container.current && !container.current.contains(event.target as Node)) setOpenAt(null)
    }
    const dismissWithEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      setOpenAt(null)
      if (container.current?.contains(event.target as Node)) trigger.current?.focus()
    }
    window.addEventListener('pointerdown', dismissOutside)
    window.addEventListener('keydown', dismissWithEscape)
    return () => {
      window.removeEventListener('pointerdown', dismissOutside)
      window.removeEventListener('keydown', dismissWithEscape)
    }
  }, [open])

  const visibleCount = !open && badge.key === countKey ? badge.count : null
  const items = preview.result?.items.slice(0, previewLimit) ?? []
  return (
    <div className="notification-preview" ref={container}>
      <button type="button" className="m1-topbar-icon notification-bell" ref={trigger}
        aria-expanded={open} aria-controls={open ? panelId : undefined}
        aria-label={
          !open && badge.key === countKey && badge.error ? `Thông báo; không tải được số mới: ${badge.error}` :
            visibleCount && visibleCount > 0 ? `Thông báo mới chưa đọc: ${visibleCount}` : 'Thông báo'
        }
        onClick={() => {
          setOpenAt(open ? null : viewKey)
          if (!open) setRevision(value => value + 1)
        }}>
        <Bell size={18} aria-hidden="true" />
        {visibleCount !== null && visibleCount > 0 && <span className="notification-bell__count" aria-hidden="true">
          {visibleCount > 99 ? '99+' : visibleCount}
        </span>}
      </button>
      {open && (
        <section id={panelId} className="notification-preview-panel" aria-label="Thông báo gần đây">
          <header><h2>Thông báo gần đây</h2></header>
          <div className="notification-preview-body">
            {preview.loading && <p className="notification-list-state" role="status">Đang tải thông báo…</p>}
            {preview.error && <div className="notification-list-state" role="alert">
              <p>{preview.error}</p>
              <button type="button" className="ws-button ws-button--secondary" onClick={() => { invalidatePlatformCache(); setRevision(value => value + 1) }}>Thử tải lại</button>
            </div>}
            {preview.result && (items.length ? (
              <ul className="notification-preview-list">
                {items.map(item => {
                  const path = resourcePath(item, profile?.userType === 'CUSTOMER')
                  const { title, body } = displayCopy(item)
                  const content = <>
                    <strong>{title}</strong>
                    {body && <p>{body}</p>}
                    <time dateTime={item.createdAt}>{formatDate(item.createdAt, true)}{!item.readAt && ' · Chưa đọc'}</time>
                  </>
                  return (
                    <li key={item.id} data-unread={!item.readAt || undefined}>
                      {path ? <Link to={path} onClick={() => setOpenAt(null)}>{content}</Link> : <div>{content}</div>}
                    </li>
                  )
                })}
              </ul>
            ) : <p className="notification-list-state">Bạn chưa có thông báo.</p>)}
          </div>
          <footer>
            <Link to={href} onClick={() => setOpenAt(null)}>
              Xem tất cả <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </footer>
        </section>
      )}
    </div>
  )
}
