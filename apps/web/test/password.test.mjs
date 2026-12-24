import assert from 'node:assert/strict'
import test from 'node:test'
import { hooks, nodes, webTab } from './helpers/web-tab.mjs'

test('password controls reveal only the selected field and change the eye icon without submitting', () => {
  const host = hooks()
  const { PasswordField } = webTab(() => {}).load('components/PasswordField.tsx', {
    react: host.react, 'react/jsx-runtime': host.jsx,
    'lucide-react': { Eye: 'eye', EyeOff: 'eye-off' }, './password-field.css': {},
  })
  const render = () => host.render(() => [
    PasswordField({ label: 'Mật khẩu mới', value: 'FakePassword1!' }),
    PasswordField({ label: 'Nhập lại mật khẩu', value: 'FakePassword1!' }),
  ])
  const inputTypes = tree => nodes(tree, n => n.type === 'input').map(input => input.props.type)
  const toggle = tree => nodes(tree, n => n.type === 'button')[0]

  const hidden = render()
  assert.deepEqual(inputTypes(hidden), ['password', 'password'])
  assert.equal(toggle(hidden).props.type, 'button')
  assert.equal(toggle(hidden).props.children.type, 'eye')
  toggle(hidden).props.onClick()

  const shown = render()
  assert.deepEqual(inputTypes(shown), ['text', 'password'])
  assert.equal(nodes(shown, n => n.type === 'input')[0].props.value, 'FakePassword1!')
  assert.equal(toggle(shown).props.children.type, 'eye-off')
  assert.match(toggle(shown).props['aria-label'], /Ẩn mật khẩu/)
  toggle(shown).props.onClick()
  assert.deepEqual(inputTypes(render()), ['password', 'password'])
})

test('the reissue page requires the emailed password and matching new passwords', async () => {
  const host = hooks()
  const challengeId = 'bf565b20-0000-4000-8000-000000000001'
  const calls = []
  const tab = webTab((url, options) => {
    calls.push({ url, body: JSON.parse(options.body) })
    return new Response(null, { status: 204 })
  })
  const auth = tab.load('auth/password.ts', {
    '../api/client': tab.client, '../api/config': tab.config, './session': { clearTokens() {} },
  })
  const { ReissuedPasswordPage } = tab.load('routes/PasswordPages.tsx', {
    react: host.react, 'react/jsx-runtime': host.jsx,
    'react-router-dom': { Link: 'link', useLocation: () => ({ hash: `#challenge=${challengeId}` }) },
    'lucide-react': { ArrowLeft: 'icon' }, '../components/PageTitle': {}, '../components/PasswordField': { PasswordField: 'password-field' },
    '../api/client': tab.client, '../auth/session': tab.session, '../auth/password': auth,
    '../auth/entry': tab.load('auth/entry.ts'),
    '../features/public/PlatformLoginExperience': 'platform-layout',
    './AuthStory': { AuthBrand: 'brand' }, './password-pages.css': {},
  })
  const page = ReissuedPasswordPage()
  const render = () => host.render(page.type, page.props)
  const fields = tree => nodes(tree, n => n.type === 'password-field')
  const submit = tree => nodes(tree, n => n.type === 'form')[0].props.onSubmit({ preventDefault() {} })
  const inputs = fields(render())
  assert.deepEqual(inputs.map(field => field.props.label), ['Mật khẩu tạm', 'Mật khẩu mới', 'Nhập lại mật khẩu mới'])
  assert.ok(inputs.every(field => field.props.required))
  const temporaryPassword = 't'.repeat(24), newPassword = 'NewPassword1!'
  inputs[0].props.onChange({ target: { value: temporaryPassword } })
  inputs[1].props.onChange({ target: { value: newPassword } })
  inputs[2].props.onChange({ target: { value: 'DifferentPassword1!' } })
  await submit(render())
  assert.equal(calls.length, 0)
  fields(render())[2].props.onChange({ target: { value: newPassword } })
  await submit(render())
  assert.deepEqual(calls, [{ url: '/gateway/api/identity/auth/reset-reissued-password', body: { challengeId, temporaryPassword, newPassword } }])
  assert.match(JSON.stringify(render()), /Đã đặt lại mật khẩu/)
})

test('the forgot password form sends only the email by default', async () => {
  const host = hooks()
  const calls = []
  const tab = webTab((url, options) => {
    calls.push({ url, body: JSON.parse(options.body) })
    return Response.json({ challengeId: 'bf565b20-0000-4000-8000-000000000001' }, { status: 202 })
  })
  const auth = tab.load('auth/password.ts', {
    '../api/client': tab.client, '../api/config': tab.config, './session': { clearTokens() {} },
  })
  const { ForgotPasswordPage } = tab.load('routes/PasswordPages.tsx', {
    react: host.react, 'react/jsx-runtime': host.jsx,
    'react-router-dom': { useLocation: () => ({ hash: '' }) },
    'lucide-react': {}, '../components/PageTitle': { PageTitle: 'page-title' },
    '../components/PasswordField': { PasswordField: 'password-field' },
    '../api/client': tab.client, '../auth/session': { useSession: () => ({ profile: null }) },
    '../auth/password': auth, './AuthStory': { __esModule: true, default: 'auth-story' },
    '../auth/entry': tab.load('auth/entry.ts'),
    '../features/public/PlatformLoginExperience': 'platform-layout',
    './password-pages.css': {},
  })
  const render = () => host.render(ForgotPasswordPage)
  const [email] = nodes(render(), n => n.type === 'input' && n.props.type === 'email')
  email.props.onChange({ target: { value: ' person@example.test ' } })
  await nodes(render(), n => n.type === 'form')[0].props.onSubmit({ preventDefault() {} })
  assert.deepEqual(calls, [{ url: '/gateway/api/identity/auth/forgot-password', body: { email: 'person@example.test' } }])
  assert.equal(nodes(render(), n => n.type === 'input' && n.props.autoComplete === 'one-time-code').length, 1)
})

test('password recovery uses public Gateway routes and clears the session only after success', async () => {
  const calls = []
  let cleared = 0
  const tab = webTab(async (url, options) => {
    calls.push({ url, options })
    if (url.endsWith('forgot-password')) return Response.json({ message: 'Accepted', challengeId: 'challenge' }, { status: 202 })
    if (JSON.parse(options.body).otp === '000000') return Response.json({ code: 'INVALID_PASSWORD_RESET', message: 'Invalid' }, { status: 400 })
    return new Response(null, { status: 204 })
  })
  const password = tab.load('auth/password.ts', {
    '../api/client': tab.client,
    '../api/config': tab.config,
    './session': { clearTokens: () => { cleared++ } },
  }, { TextEncoder })

  assert.equal((await password.forgotPassword({ email: 'a@example.com' })).challengeId, 'challenge')
  assert.equal(calls[0].url, '/gateway/api/identity/auth/forgot-password')
  assert.equal(calls[0].options.headers.Authorization, undefined)
  await assert.rejects(password.resetPassword({ challengeId: 'challenge', otp: '000000', newPassword: 'GoodPassword123!' }), { code: 'INVALID_PASSWORD_RESET' })
  assert.equal(cleared, 0)
  await password.resetPassword({ challengeId: 'challenge', otp: '123456', newPassword: 'GoodPassword123!' })
  assert.equal(cleared, 1)
  assert.equal(calls.at(-1).url, '/gateway/api/identity/auth/reset-password')
})

test('change password sends the active token and does not clear it on failure', async () => {
  let cleared = 0
  let fail = true
  const calls = []
  const tab = webTab(async (url, options) => {
    calls.push({ url, options })
    return fail ? Response.json({ code: 'CURRENT_PASSWORD_INVALID', message: 'Wrong' }, { status: 400 }) : new Response(null, { status: 204 })
  })
  const password = tab.load('auth/password.ts', {
    '../api/client': tab.client,
    '../api/config': tab.config,
    './session': { clearTokens: () => { cleared++ } },
  }, { TextEncoder })
  const input = { currentPassword: 'old', newPassword: 'GoodPassword123!' }
  await assert.rejects(password.changePassword(input), { code: 'CURRENT_PASSWORD_INVALID' })
  assert.equal(cleared, 0)
  fail = false
  await password.changePassword(input)
  assert.equal(cleared, 1)
  assert.equal(calls.at(-1).url, '/gateway/api/identity/auth/change-password')
  assert.equal(calls.at(-1).options.headers.Authorization, 'Bearer access-token')
})

test('platform recovery preserves the platform shell and the correct return entry',()=>{
  const host=hooks(),tab=webTab(async()=>{})
  const {ForgotPasswordPage}=tab.load('routes/PasswordPages.tsx',{
    react:host.react,'react/jsx-runtime':host.jsx,
    'react-router-dom':{Link:'link',Navigate:'navigate',useLocation:()=>({pathname:'/platform/forgot-password',hash:''})},
    'lucide-react':{},'../components/PageTitle':{PageTitle:'page-title'},'../components/PasswordField':{},
    '../api/client':tab.client,'../auth/session':{useSession:()=>({profile:null})},'../auth/password':{},
    '../auth/entry':tab.load('auth/entry.ts'),'./AuthStory':{},'./password-pages.css':{},
    '../features/public/PlatformLoginExperience':'platform-layout',
  })
  const tree=host.render(ForgotPasswordPage)
  assert.equal(tree.type,'platform-layout')
  assert.equal(nodes(tree,n=>n.type==='page-title')[0].props.back.to,'/platform/login')
})
