import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat, unlink } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { openRegister } from './register.mjs'
import { ApiError, check } from './validation.mjs'
import { maxAge } from './accounts.mjs'

const maxBody = 1024 * 1024
const invalidBody = 'تکایە زانیارییەکان بپشکنەوە.'
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
}

function notFound() {
  throw new ApiError(404, 'داواکارییەکە نەدۆزرایەوە.')
}

function sendJson(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}

function ensureLocalWrite(req) {
  // Proxies can rewrite Host. Trust browser-supplied fetch metadata first.
  const site = req.headers['sec-fetch-site']
  const origin = req.headers.origin
  const host = req.headers.host
  const acceptable = site
    ? site === 'same-origin'
    : !origin || origin === 'http://' + host || origin === 'https://' + host
  if (!acceptable) throw new ApiError(403, 'ئەم داواکارییە ڕێگەپێدراو نییە.')
}

async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')
    throw new ApiError(415, invalidBody)
  const chunks = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > maxBody) {
      req.resume()
      throw new ApiError(413, 'قەبارەی داواکارییەکە زۆر گەورەیە.')
    }
    chunks.push(chunk)
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (data && typeof data === 'object' && !Array.isArray(data)) return data
  } catch {
    /* Invalid JSON */
  }
  throw new ApiError(400, invalidBody)
}

function cookie(req) {
  return /(?:^|;\s*)cashier_session=([a-zA-Z0-9_-]+)/.exec(req.headers.cookie ?? '')?.[1]
}

function authenticated(req, accounts) {
  const actor = accounts.current(cookie(req))
  const expected = req.headers['x-cashier-id']
  check(actor && (expected === undefined || actor.id === expected), 'تکایە دووبارە بچۆ ژوورەوە.', 401)
  return actor
}

async function handleApi(req, res, path, register, dbPath) {
  const { accounts } = register
  const route = req.method + ' ' + path
  const ok = (data) => sendJson(res, 200, data)
  const token = cookie(req)
  function signIn(user) {
    const next = accounts.rotate(token, user)
    const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https'
    res.setHeader(
      'Set-Cookie',
      'cashier_session=' +
        next +
        '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
        (next ? maxAge : 0) +
        (secure ? '; Secure' : ''),
    )
    ok({ setup: accounts.setup(), user: accounts.current(next) })
  }

  if (route === 'GET /api/session') return ok({ setup: accounts.setup(), user: accounts.current(token) })
  if (req.method !== 'GET') ensureLocalWrite(req)
  if (route === 'POST /api/setup' || route === 'POST /api/login') {
    const body = await readBody(req)
    if (req.headers['x-cashier-id'] !== undefined) authenticated(req, accounts)
    return signIn(
      route === 'POST /api/setup'
        ? accounts.create(body, true)
        : accounts.login(body, req.socket.remoteAddress),
    )
  }

  const actor = authenticated(req, accounts)
  if (route === 'POST /api/logout') return signIn(null)
  if (route === 'GET /api/state') return ok(register.state(actor))
  const staffAction = route === 'POST /api/password' || route === 'POST /api/sales'
  check(staffAction || actor.role === 'manager', 'مۆڵەتی ئەم کارەت نییە.', 403)

  if (route === 'GET /api/backup') return sendBackup(res, register, dbPath)
  if (route === 'GET /api/accounts') return ok({ accounts: accounts.list() })
  const account = /^PUT \/api\/accounts\/([\w-]+)$/.exec(route)
  const product = /^\/api\/products\/([\w-]+)$/.exec(path)
  const refund = /^POST \/api\/sales\/(\d+)\/return$/.exec(route)
  const match = req.headers['if-match']
  const expectedStock = match === undefined ? undefined : Number(match.replaceAll('"', ''))
  let body
  if (!refund && (req.method === 'POST' || req.method === 'PUT')) {
    body = await readBody(req)
    // A different tab may have revoked the session while an upload was in flight.
    authenticated(req, accounts)
  }

  if (route === 'POST /api/password') return signIn(accounts.changePassword(actor, body))
  if (route === 'POST /api/accounts' || account) {
    if (account) accounts.update(actor, account[1], body)
    else accounts.create(body)
    return ok({ accounts: accounts.list() })
  }

  if (route === 'POST /api/sales') register.checkout(body, actor)
  else if(route==='POST /api/journal')register.journal(body)
  else if (route === 'POST /api/products') register.createProduct(body)
  else if (route === 'POST /api/archive-samples') register.archiveSamples(body)
  else if (route === 'PUT /api/settings') register.updateSettings(body, actor)
  else if (product && req.method === 'PUT') register.updateProduct(product[1], body, expectedStock)
  else if (product && req.method === 'DELETE') register.deleteProduct(product[1], expectedStock)
  else if (refund) register.refund(Number(refund[1]))
  else notFound()
  ok(register.state(actor))
}

async function sendBackup(res, register, dbPath) {
  const folder = dbPath === ':memory:' ? tmpdir() : dirname(dbPath)
  const file = join(folder, randomUUID() + '.sqlite')
  try {
    register.backup(file)
    const date = new Date().toISOString().slice(0, 10)
    res.writeHead(200, {
      'Content-Type': 'application/vnd.sqlite3',
      'Content-Disposition': 'attachment; filename="cashier-' + date + '.sqlite"',
    })
    await pipeline(createReadStream(file), res)
  } finally {
    await unlink(file).catch((err) => {
      if (err.code !== 'ENOENT') console.error(err)
    })
  }
}

async function serveAsset(req, res, path, staticDir, register) {
  if (req.method !== 'HEAD' && req.method !== 'GET') notFound()
  if (path.startsWith('/products/upload-')) {
    authenticated(req, register.accounts)
    const data = register.image(path)
    if (!data) notFound()
    res.writeHead(200, { 'Content-Type': data.mime, 'Cache-Control': 'private, no-store' })
    res.end(data.bytes)
    return
  }
  if (path === '/' || /^\/[\w-]+$/.test(path)) path = '/index.html'
  if (!/^\/(?:[\w-]+\/)*[\w.-]+$/.test(path) || !mime[extname(path)]) notFound()
  const file = join(staticDir, path)
  const info = await stat(file).catch((err) => {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') notFound()
    throw err
  })
  if (!info.isFile()) notFound()
  res.writeHead(200, {
    'Content-Type': mime[extname(file)],
    'Content-Length': info.size,
    'Cache-Control': 'no-cache',
  })
  if (req.method === 'HEAD') res.end()
  else await pipeline(createReadStream(file), res)
}

export function createApp({ dbPath, staticDir, seed, makeServer = createServer }) {
  const register = openRegister(dbPath, seed)
  const server = makeServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Cache-Control', 'no-store')
    try {
      const path = req.url.split('?')[0]
      if (path.startsWith('/api/')) await handleApi(req, res, path, register, dbPath)
      else await serveAsset(req, res, path, staticDir, register)
    } catch (err) {
      if (res.headersSent || res.destroyed) return res.destroy()
      if (err instanceof ApiError) sendJson(res, err.status, { error: err.message })
      else {
        console.error(err)
        sendJson(res, 500, { error: 'هەڵەیەک ڕوویدا. تکایە دووبارە هەوڵ بدەرەوە.' })
      }
    }
  })
  server.once('close', register.close)
  return server
}
