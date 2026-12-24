import test from 'node:test'
import assert from 'node:assert/strict'
import { webTab } from './helpers/web-tab.mjs'
test('commercial preview uses exact VND arithmetic and clamped exclusive calendar dates', () => {
  const data = webTab(async () => {}).load('features/platform/platform-data.ts')
  assert.equal(data.previewPrice(1499000, 12, 1000), 16189200)
  assert.equal(data.previewPrice(101, 1, 5000), 50)
  assert.equal(data.previewPrice(1e9, 120, 0), 120000000000)
  assert.equal(data.previewPrice(100, 1, 1.2), null)
  assert.equal(data.exclusiveEnd('2027-01-31', 1), '2027-02-27')
  assert.equal(data.exclusiveEnd('2028-01-31', 1), '2028-02-28')
})
test('platform cache deduplicates requests and invalidation rejects pending stale results', async () => {
  const { platformCache: cache } = webTab(async () => {})
  let calls = 0, resolve
  const load = () => { calls++; return new Promise(r => { resolve = r }) }
  const one = cache.platformCached('account:1', load), two = cache.platformCached('account:1', load)
  assert.equal(calls, 1); resolve({ value: 1 })
  assert.deepEqual(await one, { value: 1 }); assert.deepEqual(await two, { value: 1 })
  const late = cache.platformCached('account:2', load)
  cache.invalidatePlatformCache(); resolve('old-account')
  await assert.rejects(late, /đã thay đổi/)
  assert.equal(await cache.platformCached('account:2', async () => 'fresh'), 'fresh')
})
test('platform navigation adds only administrative routes for Platform Admin', () => {
  const roles = webTab(async () => {}).load('features/workspace/role-workspace.ts')
  assert.ok(roles.navigationFor(['PLATFORM_ADMIN']).some(r => r.path === '/admin/plans'))
  assert.ok(roles.navigationFor(['PLATFORM_ADMIN']).some(r => r.path === '/admin/tenants'))
  assert.ok(!roles.navigationFor(['PLATFORM_ADMIN']).some(r => r.path === '/admin/contracts'))
  assert.ok(roles.navigationFor(['PLATFORM_ADMIN']).some(r => r.path === '/admin/audit-logs'))
  for (const role of ['TENANT_ADMIN', 'SERVICE_MANAGER', 'CUSTOMER_ADMIN', 'CUSTOMER_USER'])
    assert.ok(roles.navigationFor([role]).every(r => !r.path.startsWith('/admin/')))
})
