import test from 'node:test'
import assert from 'node:assert/strict'
import { hooks, nodes, webTab, settle } from './helpers/web-tab.mjs'

class InitialPasswordRequired extends Error { challenge = "challenge" }

function page(area='business', { login, search='', profile=null }={}) {
  const h=hooks(),tab=webTab(async()=>{}),calls=[],navigations=[]
  const {default:LoginPage}=tab.load('features/public/LoginPage.tsx',{
    react:h.react,'react/jsx-runtime':h.jsx,
    'react-router-dom':{Link:'link',Navigate:'navigate',useLocation:()=>({search}),useNavigate:()=> (...args)=>navigations.push(args)},
    'lucide-react':{ArrowRight:'icon',ShieldCheck:'icon'},
    '../../auth/access':{home:roles=>roles.includes('PLATFORM_ADMIN')?'/admin/dashboard':'/dashboard'},
    '../../auth/entry':tab.load('auth/entry.ts'),
    '../../auth/session':{InitialPasswordRequired,changeInitial:async (challenge,password)=>calls.push({challenge,password}),useSession:()=>({profile,setProfile:p=>calls.push({profile:p})}),login:async input=>{calls.push({input:JSON.parse(JSON.stringify(input))});return login?login(input):{roles:[area==='platform'?'PLATFORM_ADMIN':'SERVICE_MANAGER']}}},
    '../../components/PasswordField':{PasswordField:'password'},
    './LoginExperience':'business-layout','./PlatformLoginExperience':'platform-layout',
  }, { Error })
  const render=()=>h.render(LoginPage,{area})
  const field=name=>nodes(render(),node=>node.props?.name===name)[0]
  const fill=(name,value)=>field(name).props.onChange({target:{value}})
  const submit=()=>nodes(render(),node=>node.type==='form')[0].props.onSubmit({preventDefault(){}})
  return {render,fill,submit,calls,navigations,h}
}

test('platform door contains no enterprise code or role checkbox and submits only email/password',async()=>{
  const p=page('platform')
  assert.equal(p.render().type,'platform-layout')
  assert.equal(nodes(p.render(),n=>n.props?.name==='tenantCode'||n.props?.type==='checkbox').length,0)
  p.fill('email',' Admin@Example.Test ');p.fill('password','secret')
  await p.submit()
  assert.deepEqual(p.calls[0].input,{email:'admin@example.test',password:'secret'})
  assert.equal(p.navigations[0][0],'/admin/dashboard')
})

test('business door asks only for email and password and preserves a valid deep link',async()=>{
  const p=page('business',{search:'?next=%2Fportal%2Fqr%2Fabc%2Fsecure'})
  assert.equal(nodes(p.render(),n=>n.props?.name==='tenantCode'||n.props?.type==='checkbox').length,0)
  p.fill('email','Staff@Example.Test');p.fill('password','secret')
  await p.submit()
  assert.deepEqual(p.calls[0].input,{email:'staff@example.test',password:'secret'})
  assert.equal(p.navigations[0][0],'/portal/qr/abc/secure')
})

test('login failure stays on the form, translates credential errors and permits a retry without duplicate submissions',async()=>{
  let release
  const p=page('business',{login:()=>new Promise((_,reject)=>{release=reject})})
  p.fill('email','admin@example.test');p.fill('password','secret')
  const flight=p.submit();p.submit()
  assert.equal(p.calls.length,1);assert.ok(nodes(p.render(),n=>n.type==='fieldset')[0].props.disabled)
  release(new Error('Invalid tenant code, email or password'));await flight;await settle()
  const alert=nodes(p.render(),n=>n.props?.role==='alert')[0]
  assert.match(alert.props.children[0],/Email hoặc mật khẩu chưa đúng/)
  assert.match(alert.props.children[1].props.children,/kích hoạt tài khoản/)
  assert.equal(p.navigations.length,0);assert.equal(nodes(p.render(),n=>n.type==='fieldset')[0].props.disabled,false)
})

test('an authenticated platform user returns to its admin deep link and cannot be redirected into the enterprise area',()=>{
  const good=page('platform',{search:'?next=%2Fadmin%2Ftenants%3Fq%3DMP',profile:{roles:['PLATFORM_ADMIN']}})
  assert.equal(good.render().props.to,'/admin/tenants?q=MP')
  const bad=page('platform',{search:'?next=%2Fapp%2Fequipment',profile:{roles:['PLATFORM_ADMIN']}})
  assert.equal(bad.render().props.to,'/admin/dashboard')
})

test('home routing keeps Platform Admin inside admin while enterprise roles keep their existing dashboard',()=>{
  const access=webTab(async()=>{}).load('auth/access.ts')
  assert.equal(access.home(['PLATFORM_ADMIN']),'/admin/dashboard')
  assert.equal(access.home(['SERVICE_MANAGER']),'/dashboard')
  assert.equal(access.home(['CUSTOMER_ADMIN']),'/dashboard')
  assert.equal(access.home([]),'/403')
})

test('temporary password must be confirmed before login resumes', async () => {
  const p = page('business', { login: ({password}) => {
    if (password === 'temporary') throw new InitialPasswordRequired()
    return { roles: ['SERVICE_MANAGER'] }
  } })
  p.fill('email', 'staff@example.test')
  p.fill('password', 'temporary')
  await p.submit()
  assert.equal(p.navigations.length, 0)
  p.fill('password', 'replacement')
  p.fill('confirm', 'mismatch')
  await p.submit()
  assert.equal(p.calls.length, 1)
  p.fill('confirm', 'replacement')
  await p.submit()
  assert.deepEqual(p.calls[1], { challenge: 'challenge', password: 'replacement' })
  assert.equal(p.calls[2].input.password, 'replacement')
  assert.equal(p.navigations[0][0], '/dashboard')
})
