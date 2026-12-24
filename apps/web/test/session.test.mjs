import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

// Execute the real modules in a fresh tab, with deterministic network ordering.
function tab(fetch, { pathname = '/', data = new Map() } = {}) {
  const sessionStorage = {
    get length() {
      return data.size
    },
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  }
  const globals = {
    fetch,
    sessionStorage,
    window: Object.assign(new EventTarget(), { location: { pathname } }),
    Event,
    AbortSignal,
    console,
  }
  function load(path, imports = {}) {
    const code = ts.transpileModule(
      readFileSync(new URL(path, import.meta.url), 'utf8'),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.ReactJSX,
          target: ts.ScriptTarget.ES2023,
        },
        fileName: path,
      },
    ).outputText
    const exports = {}
    vm.runInNewContext(
      code,
      {
        ...globals,
        exports,
        require: (name) => {
          if (!(name in imports)) throw new Error(`Unexpected import ${name}`)
          return imports[name]
        },
      },
      { filename: path },
    )
    return exports
  }
  const platformCache = load('../src/api/platform-cache.ts')
  const entry = load('../src/auth/entry.ts')
  const session = load('../src/auth/session.tsx', {
    './entry': entry,
    '../api/platform-cache': platformCache,
    react: { createContext: () => ({}) },
    'react/jsx-runtime': {},
    '../api/config': { identityBase: 'http://identity.test' },
  })
  const client = load('../src/api/client.ts', {
    './platform-cache': platformCache,
    '../features/workspace/branch-context': { selectedBranchId: () => '', withBranchFilter: (_area, path) => path },
    '../auth/session': session,
    './config': { bases: { assetM2: 'http://asset.test' } },
  })
  return { session, api: client.api, sessionStorage, entry }
}
function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
const ok = (value) => Response.json(value)

test('login rate limit explains the wait and never creates a stored session', async () => {
  const browser = tab(async () => new Response(JSON.stringify({ code: 'RATE_LIMIT_EXCEEDED' }), {
    status: 429, headers: { 'content-type': 'application/json', 'Retry-After': '61' },
  }))
  await assert.rejects(browser.session.login({ email: 'manager@demo.local', password: 'demo' }),
    /Đã vượt giới hạn.*2 phút/)
  assert.equal(browser.sessionStorage.getItem('pbl6.session.refresh'), null)
})

const tokens = (label) => ({
  accessToken: `access-${label}`,
  refreshToken: `refresh-${label}`,
})
const profile = (label) => ({
  id: label,
  roles: ['SERVICE_MANAGER'],
  userType: 'TENANT_STAFF',
  tenantId: label,
})

test('parallel refresh requests share one rotation', async () => {
  const response = deferred()
  let calls = 0
  const { session, sessionStorage } = tab(() => {
    calls++
    return response.promise
  })
  sessionStorage.setItem('pbl6.session.refresh', 'old')
  const a = session.refresh(),
    b = session.refresh()
  assert.equal(a, b)
  response.resolve(ok(tokens('new')))
  assert.deepEqual(await Promise.all([a, b]), ['access-new', 'access-new'])
  assert.equal(calls, 1)
})

test('logout cannot be undone by a late successful refresh; rotated token is revoked', async () => {
  const response = deferred(),
    revoked = []
  const { session, sessionStorage } = tab(async (url, options) => {
    if (url.endsWith('/auth/refresh')) return response.promise
    revoked.push(JSON.parse(options.body).refreshToken)
    return ok({})
  })
  sessionStorage.setItem('pbl6.session.refresh', 'old')
  sessionStorage.setItem('pbl6.registration.test', 'pending-request')
  const flight = session.refresh()
  const rejected = assert.rejects(flight, /Phiên đăng nhập đã thay đổi/)
  await session.logout()
  response.resolve(ok(tokens('late')))
  await rejected
  assert.equal(session.getAccessToken(), '')
  assert.equal(sessionStorage.getItem('pbl6.session.refresh'), null)
  assert.equal(sessionStorage.getItem('pbl6.registration.test'), null)
  assert.deepEqual(revoked, ['old', 'refresh-late'])
})

test('an old failed refresh cannot erase a newer login', async () => {
  const response = deferred()
  const { session, sessionStorage } = tab(async (url) => {
    if (url.endsWith('/auth/refresh')) return response.promise
    if (url.endsWith('/auth/login')) return ok(tokens('new'))
    return ok(profile('new'))
  })
  sessionStorage.setItem('pbl6.session.refresh', 'old')
  const rejected = assert.rejects(session.refresh())
  await session.login({ email: 'new@example.test', password: 'test' })
  response.resolve(Response.json({ message: 'expired' }, { status: 401 }))
  await rejected
  assert.equal(session.getAccessToken(), 'access-new')
  assert.equal(sessionStorage.getItem('pbl6.session.refresh'), 'refresh-new')
})

test('mutations receiving 401 refresh authentication without replaying their POST', async () => {
  let writes = 0
  const { session, api } = tab(async (url) => {
    if (url.endsWith('/auth/login')) return ok(tokens('old'))
    if (url.endsWith('/auth/refresh')) return ok(tokens('new'))
    if (url.endsWith('/auth/me')) return ok(profile('one'))
    writes++
    return Response.json({}, { status: 401 })
  })
  await session.login({ email: 'one@example.test', password: 'test' })
  await assert.rejects(
    api.assetM2('/equipment-registrations', { method: 'POST', body: {} }),
    { code: 'AUTHENTICATION_RENEWED' },
  )
  assert.equal(writes, 1)
  assert.equal(session.getAccessToken(), 'access-new')
})

test('a GET may retry once after refresh and retains its response', async () => {
  let reads = 0
  const { session, api } = tab(async (url) => {
    if (url.endsWith('/auth/login')) return ok(tokens('old'))
    if (url.endsWith('/auth/refresh')) return ok(tokens('new'))
    if (url.endsWith('/auth/me')) return ok(profile('one'))
    return ++reads === 1
      ? Response.json({}, { status: 401 })
      : ok({ id: 'equipment' })
  })
  await session.login({ email: 'one@example.test', password: 'test' })
  assert.deepEqual(await api.assetM2('/equipment'), { id: 'equipment' })
  assert.equal(reads, 2)
})

test('a late response body cannot cross the session boundary', async () => {
  const body = deferred(),
    received = deferred()
  const { session, api } = tab(async (url) => {
    if (url.endsWith('/auth/login')) return ok(tokens('old'))
    if (url.endsWith('/auth/me')) return ok(profile('one'))
    received.resolve()
    return { ok: true, status: 200, json: () => body.promise }
  })
  await session.login({ email: 'one@example.test', password: 'test' })
  const rejected = assert.rejects(api.assetM2('/equipment'), {
    code: 'SESSION_CHANGED',
  })
  await received.promise
  session.clearTokens()
  body.resolve({ id: 'old-equipment' })
  await rejected
})

test('a failed request after logout reports SESSION_CHANGED for draft recovery handlers', async () => {
  const response = deferred(),
    received = deferred()
  const { session, api } = tab(async (url) => {
    if (url.endsWith('/auth/login')) return ok(tokens('old'))
    if (url.endsWith('/auth/me')) return ok(profile('one'))
    received.resolve()
    return response.promise
  })
  await session.login({ email: 'one@example.test', password: 'test' })
  const rejected = assert.rejects(
    api.assetM2('/equipment-registrations', { method: 'POST', body: {} }),
    { code: 'SESSION_CHANGED' },
  )
  await received.promise
  session.clearTokens()
  response.reject(new TypeError('Late network failure'))
  await rejected
})

const adminProfile = { id:'admin', userType:'PLATFORM_STAFF', tenantId:null, roles:['PLATFORM_ADMIN'] }

test('platform login, refresh and logout use only their own token store and preserve business drafts', async () => {
  const data=new Map([['pbl6.session.refresh','business-refresh'],['pbl6.registration.test','business-draft']])
  const calls=[]
  const platform=tab(async(url,options)=>{
    calls.push({url,body:options.body && JSON.parse(options.body)})
    if(url.endsWith('/auth/login'))return ok(tokens('platform'))
    if(url.endsWith('/auth/refresh'))return ok(tokens('rotated'))
    if(url.endsWith('/auth/me'))return ok(adminProfile)
    return ok({})
  },{pathname:'/platform/login',data})
  assert.equal(platform.session.getSessionArea(),'platform')
  await platform.session.login({email:'admin@example.test',password:'test'})
  assert.deepEqual(calls[0].body,{email:'admin@example.test',password:'test'})
  assert.equal(data.get('pbl6.session.platform.refresh'),'refresh-platform')
  assert.equal(data.get('pbl6.session.refresh'),'business-refresh')
  await platform.session.refresh()
  assert.equal(data.get('pbl6.session.platform.refresh'),'refresh-rotated')
  await platform.session.logout()
  assert.equal(data.has('pbl6.session.platform.refresh'),false)
  assert.equal(data.get('pbl6.session.refresh'),'business-refresh')
  assert.equal(data.get('pbl6.registration.test'),'business-draft')
  assert.equal(calls.filter(c=>c.url.endsWith('/auth/logout'))[0].body.refreshToken,'refresh-rotated')
})

test('business logout leaves platform sessions intact and a fresh admin document restores its own account',async()=>{
  const data=new Map([['pbl6.session.refresh','business-refresh'],['pbl6.session.platform.refresh','admin-refresh']])
  const business=tab(async()=>ok({}),{pathname:'/app/equipment',data})
  await business.session.logout()
  assert.equal(data.has('pbl6.session.refresh'),false)
  assert.equal(data.get('pbl6.session.platform.refresh'),'admin-refresh')
  let refreshed
  const platform=tab(async(url,options)=>{
    if(url.endsWith('/auth/refresh')){refreshed=JSON.parse(options.body).refreshToken;return ok(tokens('admin-new'))}
    return ok(adminProfile)
  },{pathname:'/admin/tenants',data})
  assert.deepEqual(await platform.session.restoreSession(),adminProfile)
  assert.equal(refreshed,'admin-refresh')
})

test('business login sends its scope without a tenant code and restores the enterprise profile',async()=>{
  const data=new Map([['pbl6.session.platform.refresh','admin-refresh']])
  const staff=profile('staff')
  const business=tab(async(url,options)=>{
    if(url.endsWith('/auth/login')){
      assert.deepEqual(JSON.parse(options.body),{email:'staff@example.test',password:'test',scope:'business'})
      return ok(tokens('business'))
    }
    return ok(staff)
  },{pathname:'/login',data})
  assert.deepEqual(await business.session.login({email:'staff@example.test',password:'test'}),staff)
  assert.equal(data.get('pbl6.session.refresh'),'refresh-business')
  assert.equal(data.get('pbl6.session.platform.refresh'),'admin-refresh')
})

test('a valid enterprise identity is rejected at the platform door and its newly issued session is revoked',async()=>{
  const data=new Map([['pbl6.session.refresh','business-refresh']]),revoked=[]
  const platform=tab(async(url,options)=>{
    if(url.endsWith('/auth/login'))return ok(tokens('wrong-area'))
    if(url.endsWith('/auth/me'))return ok(profile('staff'))
    revoked.push(JSON.parse(options.body).refreshToken);return ok({})
  },{pathname:'/platform/login',data})
  await assert.rejects(platform.session.login({email:'staff@example.test',password:'test'}),/không có quyền quản trị/)
  assert.equal(platform.session.getAccessToken(),'')
  assert.equal(data.has('pbl6.session.platform.refresh'),false)
  assert.equal(data.get('pbl6.session.refresh'),'business-refresh')
  assert.deepEqual(revoked,['refresh-wrong-area'])
})

test('a platform identity and a platform account without its admin role cannot enter the business or admin workspace',async()=>{
  for(const [pathname,user] of [['/login',adminProfile],['/platform/login',{...adminProfile,roles:[]}]]){
    const browser=tab(async(url)=>url.endsWith('/auth/me')?ok(user):ok(tokens('wrong')),{pathname})
    await assert.rejects(browser.session.login({email:'a@example.test',password:'test'}))
    assert.equal(browser.session.getAccessToken(),'')
  }
})

test('neutral activation stores a verified platform identity in the platform area without removing a business session',async()=>{
  const data=new Map([['pbl6.session.refresh','business-refresh']])
  const browser=tab(async(url)=>url.endsWith('/auth/me')?ok(adminProfile):ok(tokens('activated')),{pathname:'/activate',data})
  assert.deepEqual(await browser.session.activate({token:'activation-secret',password:'new-password'}),adminProfile)
  assert.equal(data.get('pbl6.session.platform.refresh'),'refresh-activated')
  assert.equal(data.get('pbl6.session.refresh'),'business-refresh')
  assert.equal(browser.session.getAccessToken(),'')
})

test('login return routes stay in their own area and reject external URLs, traversal and login loops',()=>{
  const {entry}=tab(async()=>ok({}))
  assert.equal(entry.safeLoginReturn('/admin/tenants?q=MP','platform'),'/admin/tenants?q=MP')
  assert.equal(entry.safeLoginReturn('/portal/qr/abc/secure','business'),'/portal/qr/abc/secure')
  assert.equal(entry.safeLoginReturn('/app/equipment?page=2','business'),'/app/equipment?page=2')
  for(const value of ['https://evil.test','//evil.test','/platform/login','/login','/admin/../app/equipment','/admin/%2e%2e/app','/admin\\\\evil','/admin/%2f%2fevil']){
    assert.equal(entry.safeLoginReturn(value,'platform'),null)
  }
  assert.equal(entry.safeLoginReturn('/admin/tenants','business'),null)
  assert.equal(entry.safeLoginReturn('/app/equipment','platform'),null)
  assert.equal(entry.sessionAreaForPath('/administrator'),'business')
})

test('restoring a legacy platform token through the business area revokes only that misplaced session',async()=>{
  const data=new Map([['pbl6.session.refresh','legacy-admin'],['pbl6.session.platform.refresh','separate-admin']]),revoked=[]
  const browser=tab(async(url,options)=>{
    if(url.endsWith('/auth/refresh'))return ok(tokens('legacy-rotated'))
    if(url.endsWith('/auth/me'))return ok(adminProfile)
    revoked.push(JSON.parse(options.body).refreshToken);return ok({})
  },{pathname:'/login',data})
  assert.equal(await browser.session.restoreSession(),null)
  assert.deepEqual(revoked,['refresh-legacy-rotated'])
  assert.equal(data.has('pbl6.session.refresh'),false)
  assert.equal(data.get('pbl6.session.platform.refresh'),'separate-admin')
})
