import { createHash, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto'

const authUrl = 'https://auth.buffer.com/auth'
const tokenUrl = 'https://auth.buffer.com/token'
const scopes = 'account:read'
export function createBuffer({ db, origin, clientId, secret, fetcher = fetch }) {
  if (!clientId) return null
  const key = Buffer.from(secret, 'hex')
  if (key.length !== 32) throw new Error('Buffer encryption requires a separate 32-byte key')
  const callback = origin + '/api/buffer/callback'
  db.exec('CREATE TABLE IF NOT EXISTS buffer_pending (state TEXT PRIMARY KEY, session_id TEXT NOT NULL, user_id TEXT NOT NULL, verifier TEXT NOT NULL, expiry INTEGER NOT NULL) STRICT')
  db.exec('CREATE TABLE IF NOT EXISTS buffer_connections (user_id TEXT PRIMARY KEY, encrypted TEXT NOT NULL, expiry INTEGER NOT NULL) STRICT')
  const save = db.prepare('INSERT INTO buffer_connections VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET encrypted = excluded.encrypted, expiry = excluded.expiry')
  const read = db.prepare('SELECT encrypted, expiry FROM buffer_connections WHERE user_id = ?')
  function seal(token, userId) {
    const nonce = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, nonce)
    cipher.setAAD(Buffer.from(userId))
    return Buffer.concat([nonce, cipher.update(token, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64')
  }
  function unseal(encrypted, userId) {
    const bytes = Buffer.from(encrypted, 'base64')
    const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
    cipher.setAAD(Buffer.from(userId))
    cipher.setAuthTag(bytes.subarray(-16))
    return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString('utf8')
  }
  return {
    status(userId) { return Boolean(read.get(userId)?.expiry > Date.now()) },
    disconnect(userId) {
      db.prepare('DELETE FROM buffer_connections WHERE user_id = ?').run(userId)
      db.prepare('DELETE FROM buffer_pending WHERE user_id = ?').run(userId)
    },
    start(userId, sessionId) {
      const now = Date.now()
      const state = randomBytes(32).toString('base64url')
      const verifier = randomBytes(32).toString('base64url')
      db.prepare('DELETE FROM buffer_pending WHERE expiry < ? OR user_id = ?').run(now, userId)
      db.prepare('INSERT INTO buffer_pending VALUES (?, ?, ?, ?, ?)').run(state, sessionId, userId, verifier, now + 300000)
      const url = new URL(authUrl)
      url.search = new URLSearchParams({ client_id: clientId, redirect_uri: callback, response_type:'code',
        scope:scopes, state, code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method:'S256', prompt:'consent' }).toString()
      return url.href
    },
    async finish(userId, sessionId, state, code) {
      const row = db.prepare('DELETE FROM buffer_pending WHERE state = ? AND session_id = ? AND user_id = ? AND expiry > ? RETURNING verifier').get(state, sessionId, userId, Date.now())
      if (!row || typeof code !== 'string' || !code || code.length > 2048) return false
      const response = await fetcher(tokenUrl, {
        method:'POST', redirect:'error', signal:AbortSignal.timeout(10000),
        body:new URLSearchParams({client_id:clientId, redirect_uri:callback, grant_type:'authorization_code',code,code_verifier:row.verifier})
      })
      if (!response.ok) return false
      const data = await response.json()
      if (typeof data.access_token !== 'string' || !/^bearer$/i.test(data.token_type) ||
          !data.scope?.split(' ').includes(scopes) || !Number.isFinite(data.expires_in) || data.expires_in <= 0) return false
      save.run(userId, seal(data.access_token, userId), Date.now() + data.expires_in * 1000)
      return true
    },
    async channels(userId) {
      const row = read.get(userId)
      if (!row || row.expiry <= Date.now()) return null
      const response = await fetcher('https://api.buffer.com', {
        method:'POST', redirect:'error', signal:AbortSignal.timeout(10000),
        headers:{ authorization:'Bearer ' + unseal(row.encrypted, userId), 'content-type':'application/json' },
        body:JSON.stringify({ query:'{ account { organizations { id name } } }' })
      })
      if (response.status === 401) { this.disconnect(userId); return null }
      if (!response.ok) throw new Error('Buffer was unavailable')
      const result = await response.json()
      if (result.errors?.length || !Array.isArray(result.data?.account?.organizations)) throw new Error('Buffer was unavailable')
      return result.data.account.organizations.map(({name})=>String(name))
    }
  }
}
