import test from 'node:test'
import assert from 'node:assert/strict'
import { createPreview } from './server.mjs'

test('separate accounts, private templates, and sign-out', async t => {
  const port = 4374
  const origin = 'http://127.0.0.1:' + port
  let exchanged=0
  let accessSeen=''
  const fetcher=async (url, options) => {
    if (url === 'https://auth.buffer.com/token') {
      assert.equal(options.body.get('client_id'),'test-client')
      assert.equal(options.body.get('redirect_uri'),origin+'/api/buffer/callback')
      assert.match(options.body.get('code_verifier'),/^[\w-]{43}$/)
      exchanged++
      return Response.json({access_token:'test-not-real',token_type:'Bearer',scope:'account:read',expires_in:3600})
    }
    assert.equal(url,'https://api.buffer.com')
    accessSeen=options.headers.authorization
    return Response.json({data:{account:{organizations:[{id:'fake',name:'first Buffer account'}]}}})
  }
  const server = await createPreview({ port,testBuffer:{ clientId:'test-client', secret:'01'.repeat(32), fetcher } })
  await new Promise((resolve, reject) => {
    server.once('error', reject).listen(port, '127.0.0.1', resolve)
  })
  t.after(() => new Promise(resolve => server.close(resolve)))
  const request = (path, { data, cookie, overrideOrigin } = {}) => fetch(origin + path, {
    method: data === undefined ? 'GET' : 'POST',
    headers: {
      ...(data === undefined ? {} : { 'Content-Type': 'application/json', Origin: overrideOrigin ?? origin }),
      ...(cookie ? { Cookie: cookie } : {})
    },
    redirect:'manual', body: data === undefined ? undefined : JSON.stringify(data)
  })
  const cookieOf = response => {
    const cookies = response.headers.getSetCookie()
    assert.ok(cookies.some(value => value.includes('pitchcut_public_preview') && value.includes('HttpOnly')))
    return cookies.map(value => value.split(';')[0]).join('; ')
  }
  const password = 'test-only-password-42'
  assert.equal((await request('/')).status, 200)
  assert.equal((await request('/api/profile')).status, 401)
  assert.equal((await request('/api/profile', { data: { caption: 'not allowed' } })).status, 401)
  const signup = name => request('/api/auth/sign-up/email', { data: { name, email: name + '@example.invalid', password } })
  const first = await signup('first')
  assert.equal(first.status, 200, await first.clone().text())
  const one = cookieOf(first)
  const second = await signup('second')
  assert.equal(second.status, 200, await second.clone().text())
  const two = cookieOf(second)
  assert.equal((await request('/api/profile', { data: { caption:'first only' }, cookie: one })).status, 200)
  assert.equal((await request('/api/profile', { data: { caption:'second only' }, cookie: two })).status, 200)
  assert.equal((await request('/api/profile', { data: { caption:'blocked' }, cookie: one, overrideOrigin: 'https://another.example' })).status, 403)
  assert.deepEqual(await (await request('/api/profile', {cookie:one})).json(), {name:'first', caption:'first only',bufferConnected:false})
  assert.deepEqual(await (await request('/api/profile', {cookie:two})).json(), {name:'second', caption:'second only',bufferConnected:false})
  const connect=await request('/api/buffer/start',{data:{},cookie:one})
  const url=new URL((await connect.json()).url)
  assert.equal(url.origin,'https://auth.buffer.com')
  assert.equal(url.searchParams.get('scope'),'account:read')
  assert.equal(url.searchParams.get('code_challenge_method'),'S256')
  const callback='/api/buffer/callback?code=test&state='+url.searchParams.get('state')
  assert.equal((await request(callback,{cookie:two})).headers.get('location'),'/?buffer=incomplete')
  assert.equal(exchanged,0)
  assert.equal((await request(callback,{cookie:one})).headers.get('location'),'/?buffer=connected')
  assert.equal((await request(callback,{cookie:one})).headers.get('location'),'/?buffer=incomplete')
  assert.equal(exchanged,1)
  assert.deepEqual(await (await request('/api/buffer/organizations',{cookie:two})).json(),{organizations:null})
  assert.deepEqual(await (await request('/api/buffer/organizations',{cookie:one})).json(),{organizations:['first Buffer account']})
  assert.equal(accessSeen,'Bearer test-not-real')
  assert.equal((await request('/api/buffer/disconnect',{data:{},cookie:one})).status,200)
  assert.deepEqual(await (await request('/api/buffer/organizations',{cookie:one})).json(),{organizations:null})
  assert.equal((await request('/api/auth/sign-out', { data: {}, cookie: one })).status, 200)
  assert.equal((await request('/api/profile', { cookie: one })).status, 401)
  const login = await request('/api/auth/sign-in/email', {data:{email:'first@example.invalid', password}})
  assert.equal(login.status, 200, await login.clone().text())
  assert.equal((await (await request('/api/profile', {cookie:cookieOf(login)})).json()).caption, 'first only')
})
