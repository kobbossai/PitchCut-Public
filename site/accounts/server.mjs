import { createBuffer } from './buffer.mjs'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { isIP } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { toNodeHandler, fromNodeHeaders } from 'better-auth/node'

export async function createPreview({ port = 4174, deployment, testBuffer } = {}) {
  if (process.env.NODE_ENV === 'production' && !deployment) throw new Error('Production requires isolated storage, HTTPS, and mail configuration.')
  const origin = deployment?.origin || 'http://127.0.0.1:' + port
  const originUrl = new URL(origin)
  if (deployment && (originUrl.protocol !== 'https:' || originUrl.origin !== origin ||
      !deployment.dbPath || deployment.dbPath === ':memory:' ||
      !/^[0-9a-f]{64}$/i.test(deployment.authSecret) || typeof deployment.sendMail !== 'function')) {
    throw new Error('Invalid deployment configuration')
  }
  if (deployment?.preview && (!deployment.ownerLogin || !deployment.getPreviewMail || deployment.buffer)) throw new Error('Owner-only preview requires a test inbox and disables Buffer.')
  const restrictedEmail=deployment?.testRecipient
  if (restrictedEmail !== undefined && (typeof restrictedEmail!=='string' || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(restrictedEmail))) throw new Error('Invalid authorised test inbox')
  const db = new DatabaseSync(deployment?.dbPath || ':memory:')
  const mail = deployment?.sendMail
  const hosted = deployment?.production === true
  if (hosted && (deployment.preview || deployment.buffer)) throw new Error('Public profiles must remain separate from other services')
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000')
  const deletePrefs = user => db.prepare('DELETE FROM prefs WHERE user_id = ?').run(user.id)
  const message = async (type, { user, url }) => {
    const link = new URL(url)
    if (link.origin !== origin) throw new Error('Invalid account email link')
    await mail({ type, to:user.email, url:link.href })
  }
  const auth = betterAuth({
    database: db, baseURL: origin, basePath: '/api/auth',
    secret: deployment?.authSecret || randomBytes(32).toString('hex'), trustedOrigins: [origin],
    emailAndPassword: { enabled: true, minPasswordLength: 12, maxPasswordLength: 128,
      requireEmailVerification: Boolean(mail), revokeSessionsOnPasswordReset: true,
      ...(mail ? { sendResetPassword: data => message('password-reset', data) } : {}) },
    ...(mail ? { emailVerification: { sendOnSignUp:true, sendVerificationEmail:data => message('verify-email', data) } } : {}),
    ...(hosted ? { user: { deleteUser: { enabled:true, afterDelete: deletePrefs } } } : {}),
    advanced: { cookiePrefix: deployment ? 'pitchcut_public' : 'pitchcut_public_preview',
      useSecureCookies: Boolean(deployment), ipAddress: {ipAddressHeaders:['x-pitchcut-client-ip']} },
    rateLimit: { enabled: true, ...(hosted ? {storage:'database'} : {}) },
    logger: { level:'error', log: () => {} }
  })
  const { runMigrations } = await getMigrations(auth.options)
  await runMigrations()
  db.exec("CREATE TABLE IF NOT EXISTS prefs (user_id TEXT PRIMARY KEY, caption TEXT NOT NULL) STRICT")
  if (deployment?.buffer && deployment.buffer.secret === deployment.authSecret) throw new Error('Separate auth and token keys are required')
  const buffer = createBuffer({ db, origin, ...deployment?.buffer, ...(!deployment ? testBuffer : {}) })
  const readPrefs = db.prepare('SELECT caption FROM prefs WHERE user_id = ?')
  const writePrefs = db.prepare('INSERT INTO prefs VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET caption = excluded.caption')
  const handleAuth = toNodeHandler(auth)
  const assets = new Map(await Promise.all([
    ['/', 'index.html', 'text/html; charset=utf-8'], ['/ui.js', 'ui.js', 'text/javascript; charset=utf-8'],
    ['/style.css', 'style.css', 'text/css; charset=utf-8'],
    ['/pitchcut-icon.png', 'pitchcut-icon.png', 'image/png'], ['/reset-password', 'index.html', 'text/html; charset=utf-8']
  ].map(async ([url, file, type]) => [url, { type, content: await readFile(new URL(file, import.meta.url)) }])))
  const authPaths = new Set(['/api/auth/sign-up/email','/api/auth/sign-in/email','/api/auth/sign-out'])
  if (mail) {
    for (const path of ['/api/auth/request-password-reset','/api/auth/reset-password','/api/auth/send-verification-email']) authPaths.add(path)
  }
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'")
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    try {
      if (req.headers.host !== originUrl.host) return send(421, {})
      if (deployment?.preview) {
        if (req.headers['tailscale-user-login'] !== deployment.ownerLogin) return send(403, {})
        req.headers.cookie = (req.headers.cookie || '').split(';').map(value => value.trim())
          .filter(value => value.startsWith('__Secure-pitchcut_public.')).join('; ')
      }
      const incomingIp=req.headers['x-pitchcut-client-ip']
      const loopback=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
      req.headers['x-pitchcut-client-ip'] = hosted && loopback && typeof incomingIp==='string' && isIP(incomingIp) ? incomingIp : req.socket.remoteAddress
      const url = new URL(req.url, origin)
      const path = url.pathname
      if (req.method === 'GET' && path === '/api/settings') return send(200,{ recovery:Boolean(mail), buffer:Boolean(buffer), preview:Boolean(deployment?.preview) })
      if (deployment?.preview && req.method === 'GET' && path === '/api/test-inbox') return send(200, deployment.getPreviewMail())
      if (req.method === 'GET' && mail && (path === '/api/auth/verify-email' || /^\/api\/auth\/reset-password\/[a-z0-9_-]{8,128}$/i.test(path))) return await handleAuth(req, res)
      if (req.method === 'GET' && assets.has(path)) {
        const asset = assets.get(path)
        res.writeHead(200, { 'Content-Type': asset.type }); return res.end(asset.content)
      }
      if (req.method !== 'GET') {
        if (req.headers.origin !== origin) return send(403, {})
        if (!req.headers['content-type']?.startsWith('application/json')) return send(415, {})
        const size = Number(req.headers['content-length'])
        if (!Number.isInteger(size) || size > 8192 || size < 2) return send(413, {})
      }
      if(hosted && req.method==='POST' && path==='/api/auth/delete-user'){
        const chunks=[]
        let size=0
        for await(const chunk of req){size+=chunk.length;if(size>8192)return send(413,{});chunks.push(chunk)}
        let data
        try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return send(400,{})}
        if(typeof data?.password!=='string' || data.password.length<12 || data.password.length>128)return send(400,{})
        const session=await auth.api.getSession({headers:fromNodeHeaders(req.headers)})
        if(!session?.user.emailVerified)return send(401,{})
        const response=await auth.handler(new Request(origin+path,{method:'POST',headers:fromNodeHeaders(req.headers),body:JSON.stringify({password:data.password})}))
        for(const [key,value] of response.headers){if(key!=='set-cookie'&&key!=='content-length')res.setHeader(key,value)}
        const cookies=response.headers.getSetCookie()
        if(cookies.length)res.setHeader('Set-Cookie',cookies)
        res.writeHead(response.status);return res.end(Buffer.from(await response.arrayBuffer()))
      }
      if (req.method === 'POST' && authPaths.has(path)) {
        const requiresEmail=['/api/auth/sign-up/email','/api/auth/request-password-reset','/api/auth/send-verification-email']
        if ((deployment?.preview || restrictedEmail!==undefined) && requiresEmail.includes(path)) {
          const chunks = []
          let size = 0
          for await (const chunk of req) {
            size += chunk.length
            if (size > 8192) return send(413,{})
            chunks.push(chunk)
          }
          const body = Buffer.concat(chunks)
          let parsed
          try { parsed = JSON.parse(body.toString('utf8')) } catch { return send(400,{}) }
          if (restrictedEmail!==undefined) {
            if (typeof parsed?.email!=='string' || parsed.email.toLowerCase()!==restrictedEmail.toLowerCase()) return send(403,{})
          } else if (!/^[a-z0-9._+-]{1,64}@example\.invalid$/i.test(parsed?.email || '')) return send(400,{})
          const request = new Request(origin + req.url, {
            method:'POST', headers:fromNodeHeaders(req.headers), body
          })
          const response = await auth.handler(request)
          for (const [key,value] of response.headers) {
            if (key !== 'set-cookie') res.setHeader(key,value)
          }
          const cookies=response.headers.getSetCookie()
          if (cookies.length) res.setHeader('Set-Cookie',cookies)
          res.writeHead(response.status)
          return res.end(Buffer.from(await response.arrayBuffer()))
        }
        return await handleAuth(req, res)
      }
      const isBuffer = buffer && path.startsWith('/api/buffer/')
      if (!isBuffer && (path !== '/api/profile' || !['GET', 'POST'].includes(req.method))) return send(404, {})
      const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
      if (!session || (mail && !session.user.emailVerified)) return send(401, {})
      const id = session.user.id
      if (isBuffer) {
        if (req.method === 'POST' && path === '/api/buffer/start') {
          return send(200,{ url:buffer.start(id, session.session.id) })
        }
        if (req.method === 'GET' && path === '/api/buffer/callback') {
          const done = await buffer.finish(id, session.session.id, url.searchParams.get('state'), url.searchParams.get('code'))
          res.writeHead(303, { Location: done ? '/?buffer=connected' : '/?buffer=incomplete' }); return res.end()
        }
        if (req.method === 'GET' && path === '/api/buffer/organizations') {
          const organizations = await buffer.channels(id)
          return send(200,{ organizations })
        }
        if (req.method === 'POST' && path === '/api/buffer/disconnect') {
          buffer.disconnect(id)
          return send(200,{ disconnected:true })
        }
        return send(404,{})
      }
      if (req.method === 'POST') {
        const bytes = []
        let size = 0
        for await (const chunk of req) {
          size += chunk.length
          if (size > 8192) return send(413, {})
          bytes.push(chunk)
        }
        let data
        try { data = JSON.parse(Buffer.concat(bytes).toString('utf8')) } catch { return send(400, {}) }
        if (typeof data?.caption !== 'string' || data.caption.length > 2000) return send(400, {})
        writePrefs.run(id, data.caption)
      }
      return send(200, { name: session.user.name, ...(buffer ? { bufferConnected:buffer.status(id) } : {}), caption: readPrefs.get(id)?.caption || '' })
    } catch {
      if (!res.headersSent) send(500, {})
      else res.end()
    }
  })
  server.on('close', () => db.close())
  return server
}
