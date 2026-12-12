export const contractStatuses = {
  UPCOMING: 'Chưa hiệu lực',
  ACTIVE: 'Đang hiệu lực',
  EXPIRING: 'Hết hạn trong 30 ngày',
  EXPIRED: 'Hết hạn',
  TERMINATED: 'Đã chấm dứt',
}

export function contractDetailPath(tenantId: string, contractId: string) {
  return `/admin/tenants/${encodeURIComponent(tenantId)}/contracts/${encodeURIComponent(contractId)}`
}

export function contractDate(date: string) {
  return date.slice(0, 10).split('-').reverse().join('/')
}

export type TenantContract = {
  commercial?: import('../features/platform/platform-data').Period | null
  effectivePeriod?: import('../features/platform/platform-data').Period | null
  id: string
  tenantId: string
  tenant: { name: string; code: string }
  number: string
  revision: number
  status: keyof typeof contractStatuses
  platformRepresentative: string
  vendorRepresentative: string
  signedOn: string
  startsOn: string
  endsOn: string
  plan: string
  scope: string
  limits?: string | null
  support?: string | null
  reason?: string | null
  recordedBy: string
  createdAt: string
  attachment?: { name: string } | null
}
