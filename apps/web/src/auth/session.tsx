/* eslint-disable react-refresh/only-export-components */
import { invalidatePlatformCache } from '../api/platform-cache'
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { identityBase } from '../api/config'
import { acceptsProfile, profileArea, refreshKeyForArea, sessionAreaForPath, type SessionArea } from './entry'

export interface Profile {
  id: string
  tenantId: string | null
  customerSiteId?:string|null
  customerId: string | null
  userType: 'PLATFORM_STAFF' | 'TENANT_STAFF' | 'CUSTOMER'
  email: string
  fullName: string
  roles: string[]
}
interface Tokens {
  accessToken: string
  refreshToken: string
}
const base = identityBase
// Each document owns one area. Crossing areas reloads before rendering private UI.
const area = sessionAreaForPath(window.location?.pathname)
const key = refreshKeyForArea(area)
export const getSessionArea = () => area
let accessToken = ''
let sessionGeneration = 0
export const getSessionGeneration = () => sessionGeneration
function assertGeneration(epoch: number) {
  if (epoch !== sessionGeneration)
    throw new Error('Phiên đăng nhập đã thay đổi.')
}
async function revoke(refreshToken: string) {
  await fetch(`${base}/auth/logout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => undefined)
}
let refreshPromise: Promise<string> | null = null
function store(tokens: Tokens, target: SessionArea = area) {
  if (target === area) accessToken = tokens.accessToken
  sessionStorage.setItem(refreshKeyForArea(target), tokens.refreshToken)
}
export function clearTokens() {
  invalidatePlatformCache()
  sessionGeneration++
  refreshPromise = null
  for (let i = sessionStorage.length - 1; i >= 0; i--) {
    const item = sessionStorage.key(i)
    if (area === 'business' && item?.startsWith('pbl6.registration.')) sessionStorage.removeItem(item)
  }
  accessToken = ''
  sessionStorage.removeItem(key)
  window.dispatchEvent(new Event('pbl6:session-cleared'))
}
export function getAccessToken() {
  return accessToken
}

async function json<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init.headers },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    if (response.status >= 500) throw new Error('Dịch vụ xác thực đang tạm gián đoạn. Vui lòng thử lại sau ít phút.')
    if (response.status === 429) {
      const seconds = Number(response.headers.get('Retry-After'))
      const wait = Number.isFinite(seconds) && seconds > 0
        ? ` Vui lòng thử lại sau khoảng ${Math.ceil(seconds / 60)} phút.`
        : ' Vui lòng chờ một lúc rồi thử lại.'
      throw new Error(`Đã vượt giới hạn số lần đăng nhập hoặc xác thực.${wait}`)
    }
    if(body.code==='INITIAL_PASSWORD_REQUIRED' && typeof body.details?.challenge==='string')throw new InitialPasswordRequired(body.details.challenge)
    const messages:Record<string,string>={
      ACCOUNT_NOT_ACTIVE:'Tài khoản chưa hoạt động hoặc đã bị khóa. Hãy liên hệ quản trị viên để kiểm tra.',
      TENANT_NOT_ACTIVE:'Doanh nghiệp đang tạm ngừng hoạt động. Hãy liên hệ quản trị viên.',
      INVALID_ACTIVATION_TOKEN:'Liên kết đã hết hạn, đã sử dụng hoặc không hợp lệ. Hãy yêu cầu quản trị viên gửi lại lời mời.',
      SITE_PENDING:'Tài khoản đang chờ phân công cơ sở. Hãy liên hệ quản trị viên.'
    }
    if(Object.hasOwn(messages,body.code))throw new Error(messages[body.code])
    throw new Error(body.message || `Identity: ${response.status}`)
  }
  return response.json() as Promise<T>
}
export class InitialPasswordRequired extends Error {
  challenge:string
  constructor(challenge:string){super('Đổi mật khẩu tạm');this.challenge=challenge}
}
export async function changeInitial(challenge:string,newPassword:string){
  const response=await fetch(base+'/auth/change-initial-password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({challenge,newPassword})})
  if(!response.ok)throw new Error((await response.json().catch(()=>({}))).message||'Vui lòng đăng nhập lại.')
}
export async function login(input: {
  email: string
  password: string
}): Promise<Profile> {
  clearTokens()
  const epoch = sessionGeneration
  const result = await json<Tokens & { user: Profile }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(area === 'business' ? { ...input, scope: 'business' } : input),
  })
  if (epoch !== sessionGeneration) {
    await revoke(result.refreshToken)
    assertGeneration(epoch)
  }
  store(result)
  try {
    return await me()
  } catch (error) {
    await revoke(result.refreshToken)
    if (epoch === sessionGeneration) clearTokens()
    throw error
  }
}
export async function activate(input: {
  token: string
  password: string
}): Promise<Profile> {
  const epoch = sessionGeneration
  const result = await json<Tokens>('/users/activate', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  try {
    assertGeneration(epoch)
    const profile = await json<Profile>('/auth/me', {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + result.accessToken },
    })
    assertGeneration(epoch)
    const target = profileArea(profile)
    if (!acceptsProfile(target, profile)) throw new Error('Tài khoản chưa có quyền truy cập khu vực này.')
    if (target === area) clearTokens()
    store(result, target)
    return profile
  } catch (error) {
    await revoke(result.refreshToken)
    throw error
  }
}
export function refresh(): Promise<string> {
  if (refreshPromise) return refreshPromise
  const token = sessionStorage.getItem(key)
  if (!token) return Promise.reject(new Error('Phiên đăng nhập đã hết hạn.'))
  const epoch = sessionGeneration
  const flight = json<Tokens>('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refreshToken: token }),
  })
    .then(async (result) => {
      if (epoch !== sessionGeneration) {
        await revoke(result.refreshToken)
        assertGeneration(epoch)
      }
      store(result)
      return result.accessToken
    })
    .catch((error) => {
      if (epoch === sessionGeneration) clearTokens()
      throw error
    })
    .finally(() => {
      if (refreshPromise === flight) refreshPromise = null
    })
  refreshPromise = flight
  return flight
}
export async function me(): Promise<Profile> {
  const epoch = sessionGeneration
  const profile = await json<Profile>('/auth/me', {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  assertGeneration(epoch)
  if (!acceptsProfile(area, profile))
    throw new Error(area === 'platform'
      ? 'Tài khoản này không có quyền quản trị nền tảng Servio.'
      : 'Tài khoản này không thuộc khu vực doanh nghiệp. Hãy dùng trang đăng nhập phù hợp.')
  return profile
}
export async function restoreSession(): Promise<Profile | null> {
  if (!sessionStorage.getItem(key)) return null
  const epoch = sessionGeneration
  try {
    await refresh()
    return await me()
  } catch {
    if (epoch === sessionGeneration) await logout()
    return null
  }
}
export async function logout() {
  const token = sessionStorage.getItem(key)
  clearTokens()
  if (token) await revoke(token)
}
interface SessionValue {
  profile: Profile | null
  setProfile: (profile: Profile | null) => void
  clear: () => void
}
const Context = createContext<SessionValue | null>(null)
export function SessionProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  useEffect(() => {
    const clear = () => setProfile(null)
    window.addEventListener('pbl6:session-cleared', clear)
    return () => window.removeEventListener('pbl6:session-cleared', clear)
  }, [])
  return (
    <Context.Provider
      value={{
        profile,
        setProfile,
        clear: () => {
          clearTokens()
          setProfile(null)
        },
      }}
    >
      {children}
    </Context.Provider>
  )
}
export function useSession() {
  const value = useContext(Context)
  if (!value) throw new Error('SessionProvider missing')
  return value
}
