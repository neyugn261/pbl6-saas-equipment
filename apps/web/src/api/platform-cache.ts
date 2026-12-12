let revision = 0
const cache = new Map<string, { expires: number; pending: Promise<unknown> }>()
export function invalidatePlatformCache() { revision++; cache.clear() }
export async function platformCached<T>(key: string, load: () => Promise<T>, force = false): Promise<T> {
  if (force) invalidatePlatformCache()
  const entry = cache.get(key)
  if (entry && entry.expires > Date.now()) return entry.pending as Promise<T>
  const version = revision
  const pending = load().then(value => {
    if (version !== revision) { if (cache.get(key)?.pending === pending) cache.delete(key); throw new Error('Dữ liệu quản trị đã thay đổi. Làm mới để tiếp tục.') }
    return value
  }).catch(error => { if (cache.get(key)?.pending === pending) cache.delete(key); throw error })
  cache.set(key, { expires: Date.now() + 60000, pending })
  return pending
}
