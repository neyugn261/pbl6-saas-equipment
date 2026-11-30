import { api } from '../../api/client'
import type { Page } from '../../types/domain'
import { contractDate, contractDetailPath, type TenantContract } from '../../routes/tenant-contract-data'

type PendingInvitation = {
  id: string
  tenantId: string
  fullName: string
  email: string
  createdAt: string
  invitation?: { expiresAt: string } | null
}

type PlatformNotice = {
  id: string
  eventType: string
  title: string
  body: string
  resourceType: null
  resourceId: null
  link: { to: string; label: string; category: string }
  createdAt: string
  readAt: string | null
}

const readByUser = new Map<string, Record<string, string>>()
const storageKey = (userId: string) => `pbl6.notifications.platform.read.${userId}`

function readTimes(userId: string): Record<string, string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(userId)) ?? '{}')
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      return { ...readByUser.get(userId), ...saved }
    }
  } catch { /* The current tab still remembers read notices. */ }
  return readByUser.get(userId) ?? {}
}

export function markPlatformNotificationRead(userId: string, id: string) {
  const times = readTimes(userId)
  times[id] ??= new Date().toISOString()
  readByUser.set(userId, times)
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(times))
  } catch { /* The current tab still remembers read notices. */ }
}

async function readPages<T extends { id: string }>(load: (page: number) => Promise<Page<T>>) {
  const rows = new Map<string, T>()
  for (let page = 1; ; page += 1) {
    const result = await load(page)
    for (const row of result.items) rows.set(row.id, row)
    if (!result.items.length || page * result.pageSize >= result.total) return [...rows.values()]
  }
}

export async function listPlatformNotifications(userId: string, path: string): Promise<Page<PlatformNotice>> {
  const params = new URLSearchParams(path)
  const page = Number(params.get('page')) || 1
  const pageSize = Number(params.get('pageSize')) || 20
  const filter = params.get('readStatus')
  const createdFrom = params.get('createdFrom')
  const [contracts, invitations] = await Promise.all([
    readPages(page => api.organization<Page<TenantContract>>(`/tenant-contracts?status=EXPIRING&page=${page}&pageSize=100`)),
    readPages(page => api.identity<Page<PendingInvitation>>(`/platform/provisioning/invitations?page=${page}&pageSize=100`)),
  ])
  const read = readTimes(userId)
  const items: PlatformNotice[] = contracts.map(row => {
    const id = `contract:${row.id}`
    const reminderStarts = Date.parse(`${row.endsOn.slice(0, 10)}T00:00:00+07:00`) - 30 * 86_400_000
    const contractStarts = Date.parse(`${row.startsOn.slice(0, 10)}T00:00:00+07:00`)
    const createdAt = new Date(Math.max(Date.parse(row.createdAt), contractStarts, reminderStarts)).toISOString()
    return {
      id, eventType: 'TenantContractExpiring', title: `Hợp đồng ${row.number} sắp hết hạn`,
      body: `${row.tenant.name} · Hết hạn ngày ${contractDate(row.endsOn)}`,
      resourceType: null, resourceId: null,
      link: { to: contractDetailPath(row.tenantId, row.id), label: 'Xem hợp đồng', category: 'Hợp đồng' },
      createdAt, readAt: read[id] ?? null,
    }
  })
  for (const row of invitations) {
    const expiresAt = row.invitation?.expiresAt
    const id = `invitation:${row.id}:${expiresAt ?? row.createdAt}`
    const createdAt = expiresAt ? new Date(Date.parse(expiresAt) - 86_400_000).toISOString() : row.createdAt
    items.push({
      id, eventType: 'TenantAdminInvitationPending', title: 'Lời mời quản trị viên chưa kích hoạt',
      body: `${row.fullName} · ${row.email}`,
      resourceType: null, resourceId: null,
      link: { to: `/admin/tenants/${encodeURIComponent(row.tenantId)}#section=admins`, label: 'Xem lời mời', category: 'Quản trị viên' },
      createdAt, readAt: read[id] ?? null,
    })
  }
  const filtered = items.filter(item => (
    (filter !== 'UNREAD' || !item.readAt) && (filter !== 'READ' || item.readAt) &&
    (!createdFrom || item.createdAt >= createdFrom)
  )).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
  return { items: filtered.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: filtered.length }
}
