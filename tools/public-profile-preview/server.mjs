import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { toNodeHandler, fromNodeHeaders } from 'better-auth/node'

export async function createPreview({ port = 4174 } = {}) {
  if (process.env.NODE_ENV === 'production') throw new Error('Preview only; production is disabled.')
  const origin = 'http://127.0.0.1:' + port
  const db = new DatabaseSync(':memory:')
  const auth = betterAuth({
    database: db, baseURL: origin, basePath: '/api/auth',
    secret: randomBytes(32).toString('hex'), trustedOrigins: [origin],
    emailAndPassword: { enabled: true, minPasswordLength: 12, maxPasswordLength: 128 },
    advanced: { cookiePrefix: 'pitchcut_public_preview' }, rateLimit: { enabled: true }
  })
  const { runMigrations } = await getMigrations(auth.options)
  await runMigrations()
  db.exec("CREATE TABLE prefs (user_id TEXT PRIMARY KEY, caption TEXT NOT NULL) STRICT")
  const readPrefs = db.prepare('SELECT caption FROM prefs WHERE user_id = ?')
  const writePrefs = db.prepare('INSERT INTO prefs VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET caption = excluded.caption')
  const handleAuth = toNodeHandler(auth)
  const assets = new Map(await Promise.all([
    ['/', 'index.html', 'text/html; charset=utf-8'], ['/ui.js', 'ui.js', 'text/javascript; charset=utf-8'],
    ['/style.css', 'style.css', 'text/css; charset=utf-8']
  ].map(async ([url, file, type]) => [url, { type, content: await readFile(new URL(file, import.meta.url)) }])))
  const authPaths = new Set(['/api/auth/sign-up/email','/api/auth/sign-in/email','/api/auth/sign-out'])
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'")
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    try {
      if (req.headers.host !== '127.0.0.1:' + port) return send(421, {})
      const path = new URL(req.url, origin).pathname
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
      if (req.method === 'POST' && authPaths.has(path)) return await handleAuth(req, res)
      if (path !== '/api/profile' || !['GET', 'POST'].includes(req.method)) return send(404, {})
      const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
      if (!session) return send(401, {})
      const id = session.user.id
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
      return send(200, { name: session.user.name, caption: readPrefs.get(id)?.caption || '' })
    } catch {
      if (!res.headersSent) send(500, {})
      else res.end()
    }
  })
  server.on('close', () => db.close())
  return server
}
