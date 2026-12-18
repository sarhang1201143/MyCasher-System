import { readFileSync } from 'node:fs'
import { createServer as http } from 'node:http'
import { createServer as https } from 'node:https'
import { join } from 'node:path'
import { seed } from '../src/seed.js'
import { createApp } from './app.mjs'
import { backupOptions, privatePath, startBackups } from './backups.mjs'

const root = join(import.meta.dirname, '..')
const staticDir = join(root, 'dist')
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3000)
const path = process.env.DB_PATH || join(root, 'data', 'cashier.sqlite')
const dbPath = path === ':memory:' ? path : privatePath(path, staticDir)
const { TLS_CERT_FILE, TLS_KEY_FILE } = process.env
const loopback = (ip) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)
const secure = Boolean(TLS_CERT_FILE || TLS_KEY_FILE)

if (
  (secure || (!loopback(host) && host !== 'localhost')) &&
  !(TLS_CERT_FILE && TLS_KEY_FILE)
) {
  throw Error(
    'Network registers require both TLS_CERT_FILE and TLS_KEY_FILE. For local setup run node local.mjs.',
  )
}
const tls = secure
  ? {
      cert: readFileSync(privatePath(TLS_CERT_FILE, staticDir)),
      key: readFileSync(privatePath(TLS_KEY_FILE, staticDir)),
      minVersion: 'TLSv1.2',
    }
  : null

function makeServer(handler) {
  function route(req, res) {
    // Trust the actual peer, never a forwarded IP supplied in the request.
    const local = loopback(req.socket.remoteAddress)
    if (!local && (!secure || req.url.split('?')[0] === '/api/setup')) {
      res.writeHead(403, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      res.end(
        JSON.stringify({
          error: 'هەژماری یەکەمی مەنەجەر لەسەر کۆمپیوتەری سێرڤەر دروست بکە.',
        }),
      )
      return
    }
    return handler(req, res)
  }
  return tls ? https(tls, route) : http(route)
}

const options = backupOptions(dbPath, staticDir)
const server = createApp({ dbPath, staticDir, seed, makeServer })
const backups = await startBackups(dbPath, options)
if (backups) console.log('Automatic SQLite snapshots:', options.directory)
server.listen(port, host, () => {
  const address = host.includes(':') ? '[' + host + ']' : host
  console.log(
    'Cashier listening on ' +
      (secure ? 'https://' : 'http://') +
      address +
      ':' +
      server.address().port,
  )
})

let stopping = false
async function stop() {
  if (stopping) return
  stopping = true
  await new Promise((resolve) => server.close(resolve))
  try {
    await backups?.stop()
  } catch (error) {
    console.error('Final backup failed.', error)
    process.exitCode = 1
  }
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop)
