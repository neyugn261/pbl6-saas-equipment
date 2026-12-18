export type SessionArea = 'business' | 'platform'

export function sessionAreaForPath(pathname = '/') : SessionArea {
  return /^\/(?:admin|platform)(?:\/|$)/.test(pathname) ? 'platform' : 'business'
}
export function loginPathForArea(area: SessionArea) {
  return area === 'platform' ? '/platform/login' : '/login'
}
export function refreshKeyForArea(area: SessionArea) {
  // Keep existing enterprise sessions compatible.
  return area === 'platform' ? 'pbl6.session.platform.refresh' : 'pbl6.session.refresh'
}
export function profileArea(profile: { userType: string }) : SessionArea {
  return profile.userType === 'PLATFORM_STAFF' ? 'platform' : 'business'
}
export function acceptsProfile(area: SessionArea, profile: {
  userType: string; tenantId: string | null; roles: string[]
}) {
  return area === 'platform'
    ? profile.userType === 'PLATFORM_STAFF' && profile.tenantId === null && profile.roles.includes('PLATFORM_ADMIN')
    : ['TENANT_STAFF', 'CUSTOMER'].includes(profile.userType) && Boolean(profile.tenantId)
}

/** Only return to a protected route in the same area; never an external/auth URL. */
export function safeLoginReturn(value: string | null, area: SessionArea) {
  if (!value || !value.startsWith('/') || value.startsWith('//') ||
      (value.includes('\\') || [...value].some(char => char.charCodeAt(0) <= 32)) || /%(?:2f|5c|0[0-9a-f]|1[0-9a-f])/i.test(value)) return null
  const pathname = value.split(/[?#]/)[0]
  if (/%2e/i.test(pathname) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(pathname)) return null
  return (area === 'platform'
    ? /^\/admin(?:\/|$)/.test(pathname)
    : /^\/(?:app|portal|dashboard)(?:\/|$)/.test(pathname))
    ? value : null
}
