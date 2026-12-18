import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createApp } from '../server/app.mjs'

const product = {
  name: 'شیر',
  barcode: '001234',
  category: 'شیرەمەنی',
  price: 1500,
  stock: 8,
  image: '',
}

async function fixture(t, { backup, seed = [{ id: 'milk', ...product }] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cashier-http-'))
  const dbPath = join(dir, 'cashier.sqlite')
  const staticDir = join(dir, 'dist')
  mkdirSync(staticDir)
  writeFileSync(join(staticDir, 'index.html'), '<title>کاشێر</title>')
  writeFileSync(join(dir, 'secret.txt'), 'server-only')
  if (backup) writeFileSync(dbPath, backup)

  const server = createApp({ dbPath, staticDir, seed })
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    rmSync(dir, { recursive: true, force: true })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  return (path, options) => fetch(origin + path, options)
}

const post = (body, headers = {}) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
})

const manager = { username: 'admin', name: 'ئارام', password: 'manager-test-123' }
const cashier = { username: 'sara', name: 'سارا', password: 'cashier-test-123', role: 'cashier' }
const put = (body) => ({ ...post(body), method: 'PUT' })
const sale = () => ({
  token: randomUUID(),
  items: [{ id: 'milk', qty: 2, price: 1500 }],
  discount: 500,
  method: 'cash',
  paid: 3000,
})

// Keep each client's original cookie so invalidation tests send the revoked session again.
async function authenticate(request, credentials = manager, endpoint = '/api/setup') {
  const { username, password } = credentials
  const response = await request(
    endpoint,
    post(endpoint === '/api/setup' ? credentials : { username, password }),
  )
  assert.equal(response.status, 200)
  const cookie = response.headers.get('set-cookie')
  assert.match(cookie, /HttpOnly/i)
  assert.match(cookie, /SameSite=Strict/i)
  const { setup, user } = await response.json()
  assert.equal(setup, false)
  assert.equal(user.username, credentials.username.trim().toLowerCase())
  const client = (path, options) =>
    request(path, { ...options, headers: { ...options?.headers, Cookie: cookie.split(';')[0] } })
  return Object.assign(client, { user, cookie: cookie.split(';')[0] })
}

async function createCashier(admin) {
  const response = await admin('/api/accounts', post(cashier))
  assert.equal(response.status, 200)
  const { accounts } = await response.json()
  assert.equal(accounts.length, 2)
  assert.deepEqual(await (await admin('/api/accounts')).json(), { accounts })
  const account = accounts.find((entry) => entry.username === cashier.username)
  assert.deepEqual(account, {
    id: account.id,
    name: cashier.name,
    username: cashier.username,
    active: true,
    role: 'cashier',
  })
  return account
}

test('first manager setup, authentication guards and logout invalidate the session', async (t) => {
  const request = await fixture(t)
  assert.deepEqual(await (await request('/api/session')).json(), { setup: true, user: null })
  assert.equal((await request('/api/setup', post({ ...manager, password: 'short' }))).status, 400)
  const admin = await authenticate(request)
  assert.equal(admin.user.role, 'manager')
  assert.deepEqual(await (await admin('/api/session')).json(), { setup: false, user: admin.user })
  assert.deepEqual(await (await request('/api/session')).json(), { setup: false, user: null })
  assert.equal((await request('/api/setup', post(manager))).status, 409)
  for (const [path, options] of [
    ['/api/state'],
    ['/api/backup'],
    ['/api/accounts'],
    ['/api/sales', post(sale())],
  ]) {
    const denied = await request(path, options)
    assert.equal(denied.status, 401, path)
    assert.match((await denied.json()).error, /\p{Script=Arabic}/u)
  }
  const ownAccount = '/api/accounts/' + admin.user.id
  for (const body of [{ active: false }, { password: 'other-pass-123' }]) {
    const denied = await admin(ownAccount, put(body))
    assert.ok(denied.status >= 400 && denied.status < 500)
  }
  assert.deepEqual(await (await admin('/api/logout', post({}))).json(), { setup: false, user: null })
  assert.equal((await admin('/api/state')).status, 401)
  const badLogin = await request(
    '/api/login',
    post({ username: manager.username, password: 'wrong-password' }),
  )
  assert.equal(badLogin.status, 401)
  const again = await authenticate(request, { ...manager, username: ' ADMIN ' }, '/api/login')
  assert.equal(again.user.id, admin.user.id)
  assert.notEqual(again.cookie, admin.cookie)
})

test('cashier sales use server identity, isolate receipts and prohibit manager actions', async (t) => {
  const request = await fixture(t)
  const admin = await authenticate(request)
  const account = await createCashier(admin)
  const duplicate = await admin('/api/accounts', post({ ...cashier, username: ' ＳＡＲＡ ' }))
  assert.equal(duplicate.status, 409)
  const staff = await authenticate(request, cashier, '/api/login')
  assert.deepEqual(staff.user, account)
  const stale = { 'X-Cashier-Id': admin.user.id }
  assert.equal((await staff('/api/state', { headers: stale })).status, 401)
  assert.equal((await staff('/api/sales', post(sale(), stale))).status, 401)
  assert.equal((await staff('/api/logout', post({}, stale))).status, 401)
  assert.ok((await staff('/api/state', { headers: { 'X-Cashier-Id': account.id } })).ok)
  const order = sale()
  assert.ok((await admin('/api/sales', post(order))).ok)
  const before = await (await staff('/api/state')).json()
  assert.deepEqual(before.sales, [])
  assert.equal(before.settings.cashier, cashier.name)
  const replay = await staff('/api/sales', post(order))
  assert.ok(replay.status >= 400 && replay.status < 500)
  const receipt = await staff(
    '/api/sales',
    post({ ...sale(), cashierId: admin.user.id, settings: { cashier: manager.name } }),
  )
  assert.ok(receipt.ok)
  const state = await receipt.json()
  assert.deepEqual(Object.keys(state).sort(), ['products', 'sales', 'settings'])
  assert.equal(state.sales.length, 1)
  const [own] = state.sales
  assert.equal(own.cashierId, account.id)
  assert.equal(own.settings.cashier, account.name)
  assert.equal(own.total, 2500)
  for (const [path, options] of [
    ['/api/backup'],
    ['/api/accounts'],
    ['/api/accounts', post(manager)],
    ['/api/accounts/' + account.id, put({ active: false })],
    ['/api/settings', put(state.settings)],
    ['/api/products', post(product)],
    ['/api/products/milk', put({ ...product, stock: 0 })],
    ['/api/products/milk', { method: 'DELETE' }],
    ['/api/archive-samples', post({ ids: ['milk'] })],
    ['/api/sales/' + own.id + '/return', post({})],
  ]) {
    assert.equal((await staff(path, options)).status, 403, path)
  }
  assert.deepEqual(await (await staff('/api/state')).json(), state)
  const all = await (await admin('/api/state')).json()
  assert.deepEqual(
    all.sales.map((entry) => entry.cashierId),
    [account.id, admin.user.id],
  )
  assert.equal(all.products[0].stock, 4)
  assert.ok((await admin('/api/sales/' + own.id + '/return', post({}))).ok)
  assert.ok((await (await staff('/api/state')).json()).sales[0].returnedAt)
})

test('Sorani usernames work, and changing store settings cannot impersonate another cashier', async (t) => {
  const request = await fixture(t)
  const credentials = { ...manager, username: ' هەڵۆ-١ ', name: 'هەڵۆ' }
  const setup = await authenticate(request, credentials)
  const { accounts } = await (await setup('/api/accounts')).json()
  assert.deepEqual(accounts, [setup.user])
  const session = await authenticate(request, credentials, '/api/login')
  const response = await session(
    '/api/settings',
    put({ store: 'فرۆشگا', cashier: 'ناوی تر', phone: '', footer: '' }),
  )
  const state = await response.json()
  assert.equal(state.settings.cashier, credentials.name)
  assert.equal(state.settings.store, 'فرۆشگا')
  const checkout = await session('/api/sales', post(sale()))
  assert.deepEqual((await checkout.json()).sales[0].settings, state.settings)
})

test('manager password reset and deactivation revoke existing cashier sessions', async (t) => {
  const request = await fixture(t)
  const admin = await authenticate(request)
  const account = await createCashier(admin)
  const path = '/api/accounts/' + account.id
  const first = await authenticate(request, cashier, '/api/login')
  const changed = { username: cashier.username, password: 'updated-cashier-password' }
  assert.ok((await admin(path, put({ password: changed.password }))).ok)
  assert.equal((await first('/api/state')).status, 401)
  assert.equal((await request('/api/login', post(cashier))).status, 401)
  const second = await authenticate(request, changed, '/api/login')
  const disabled = await admin(path, put({ active: false }))
  const { accounts } = await disabled.json()
  assert.equal(accounts.find((entry) => entry.id === account.id).active, false)
  assert.equal((await second('/api/state')).status, 401)
  assert.equal((await request('/api/login', post(changed))).status, 401)
  assert.ok((await admin(path, put({ active: true }))).ok)
  assert.equal((await second('/api/state')).status, 401)
  await authenticate(request, changed, '/api/login')
})

test('changing one’s own password requires the current password and revokes other sessions', async (t) => {
  const request = await fixture(t)
  const admin = await authenticate(request)
  const other = await authenticate(request, manager, '/api/login')
  const password = 'another-test-password'
  const denied = await admin('/api/password', post({ currentPassword: 'wrong-password', password }))
  assert.ok(denied.status >= 400 && denied.status < 500)
  assert.ok((await other('/api/state')).ok)
  const change = await admin('/api/password', post({ currentPassword: manager.password, password }))
  assert.deepEqual(await change.json(), { setup: false, user: admin.user })
  const cookie = change.headers.get('set-cookie')?.split(';')[0] ?? admin.cookie
  assert.ok((await request('/api/state', { headers: { Cookie: cookie } })).ok)
  assert.equal((await other('/api/state')).status, 401)
  assert.equal((await request('/api/login', post(manager))).status, 401)
  await authenticate(request, { ...manager, password }, '/api/login')
})

test('serves the built app without exposing files outside dist', async (t) => {
  const request = await fixture(t)
  const index = await request('/')
  assert.equal(index.status, 200)
  assert.match(index.headers.get('content-type'), /text\/html/)
  assert.match(await index.text(), /کاشێر/)
  const traversal = await request('/%2e%2e%2fsecret.txt')
  assert.doesNotMatch(await traversal.text(), /server-only/)
  const admin = await authenticate(request)
  const state = await admin('/api/state')
  assert.match(state.headers.get('content-type'), /application\/json/)
  assert.deepEqual((await state.json()).products, [{ id: 'milk', ...product }])
})

test('rejects cross-origin writes and invalid payloads without changing stock', async (t) => {
  const request = await authenticate(await fixture(t))
  const item = { ...product, barcode: '001235' }
  const crossSite = await request('/api/products', post(item, { Origin: 'https://other.example' }))
  assert.equal(crossSite.status, 403)
  for (const options of [
    { ...post(item), body: '{' },
    post({ ...item, stock: -1 }),
    post({ ...item, image: 'data:image/svg+xml;base64,PHN2Zy8+' }),
    post({ ...item, price: 0.5 }),
  ]) {
    const response = await request('/api/products', options)
    assert.ok(response.status >= 400 && response.status < 500)
    assert.match((await response.json()).error, /\p{Script=Arabic}/u)
  }
  const state = await (await request('/api/state')).json()
  assert.deepEqual(state.products, [{ id: 'milk', ...product }])
})

test('archives unchanged samples only, rejecting stale or invalid batches atomically', async (t) => {
  const seed = ['sample-a', 'sample-b', 'sample-c', 'milk'].map((id) => ({ ...product, id, barcode: id }))
  const request = await authenticate(await fixture(t, { seed }))
  const archive = (ids) => request('/api/archive-samples', post({ ids }))
  const update = await request('/api/products/sample-c', {
    ...post({ ...product, barcode: 'sample-c', price: 2000 }),
    method: 'PUT',
  })
  assert.ok(update.ok)
  const before = await update.json()
  for (const id of ['sample-c', 'milk', 'sample-a', 'sample-unknown']) {
    const response = await archive(['sample-a', id])
    assert.ok(response.status >= 400 && response.status < 500)
    assert.deepEqual(await (await request('/api/state')).json(), before)
  }
  const success = await archive(['sample-a'])
  assert.ok(success.ok)
  const after = { ...before, products: before.products.filter((p) => p.id !== 'sample-a') }
  assert.deepEqual(await success.json(), after)
  const retry = await archive(['sample-b', 'sample-a'])
  assert.ok(retry.status >= 400 && retry.status < 500)
  assert.deepEqual(await (await request('/api/state')).json(), after)
})

test('a downloaded SQLite backup restores the latest sale and remaining stock', async (t) => {
  const request = await authenticate(await fixture(t))
  const response = await request('/api/sales', post(sale()))
  assert.ok(response.ok)
  const state = await response.json()
  assert.equal(state.sales[0].change, 500)
  assert.deepEqual(state.sales[0].settings, state.settings)
  assert.equal(state.products[0].stock, 6)

  const download = await request('/api/backup')
  assert.equal(download.status, 200)
  assert.match(download.headers.get('content-disposition'), /attachment/i)
  const backup = Buffer.from(await download.arrayBuffer())
  assert.equal(backup.subarray(0, 16).toString(), 'SQLite format 3\0')
  assert.equal(backup.includes(Buffer.from(manager.password)), false)
  const restored = await fixture(t, { backup, seed: [] })
  assert.equal((await restored('/api/state', { headers: { Cookie: request.cookie } })).status, 401)
  const admin = await authenticate(restored, manager, '/api/login')
  assert.deepEqual(await (await admin('/api/state')).json(), state)
})
