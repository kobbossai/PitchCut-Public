import test from 'node:test'
import assert from 'node:assert/strict'
import { createPreview } from './server.mjs'

test('separate accounts, private templates, and sign-out', async t => {
  const port = 4374
  const origin = 'http://127.0.0.1:' + port
  const server = await createPreview({ port })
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
    body: data === undefined ? undefined : JSON.stringify(data)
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
  assert.deepEqual(await (await request('/api/profile', {cookie:one})).json(), {name:'first', caption:'first only'})
  assert.deepEqual(await (await request('/api/profile', {cookie:two})).json(), {name:'second', caption:'second only'})
  assert.equal((await request('/api/auth/sign-out', { data: {}, cookie: one })).status, 200)
  assert.equal((await request('/api/profile', { cookie: one })).status, 401)
  const login = await request('/api/auth/sign-in/email', {data:{email:'first@example.invalid', password}})
  assert.equal(login.status, 200, await login.clone().text())
  assert.equal((await (await request('/api/profile', {cookie:cookieOf(login)})).json()).caption, 'first only')
})
