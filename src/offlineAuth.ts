import { seed } from './seed.js'
import type { Account, Session, State } from './shared'

// Only salted verifiers are persisted. A login lasts for this instance of the app.
type Verifier = {
  salt: Uint8Array<ArrayBuffer>
  iterations: number
  hash: Uint8Array<ArrayBuffer>
}

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  if (!globalThis.crypto?.subtle)
    throw new Error('وێبگەڕەکەت پشتگیری پاراستنی وشەی نهێنی ناکات. Chrome یان Edge بەکاربهێنە.')
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  const params = { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }
  return new Uint8Array(await crypto.subtle.deriveBits(params, key, 256))
}

async function verifier(password: string): Promise<Verifier> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iterations = 600_000
  return { salt, iterations, hash: await derive(password, salt, iterations) }
}

async function matches(password: string, { salt, iterations, hash }: Verifier) {
  const actual = await derive(password, salt, iterations)
  let mismatch = hash.length ^ actual.length
  for (let i = 0; i < actual.length; i++) mismatch |= hash[i] ^ actual[i]
  return mismatch === 0
}

type Stored = Account & { verifier: Verifier; revision: string }
type Ticket = Pick<Stored, 'id' | 'revision'>
let signedIn: Ticket | null = null
const storageError =
  'نەتوانرا داتا لە وێبگەڕەکەدا بخوێنرێتەوە یان پاشەکەوت بکرێت. ڕێگەپێدان و بۆشایی بەردەست بپشکنە.'
const loginError = 'ناوی بەکارهێنەر یان وشەی نهێنی هەڵەیە.'
const forbidden = 'ڕێگەپێدانی ئەم کردارەت نییە.'

function check(ok: unknown, message = 'تکایە زانیارییەکان بپشکنەوە.', status = 400): asserts ok {
  if (!ok) throw Object.assign(new Error(message), { status })
}

function publicAccount({ id, username, name, role, active }: Stored): Account {
  return { id, username, name, role, active }
}

function current(accounts: Stored[]) {
  return accounts.find((a) => a.active && a.id === signedIn?.id && a.revision === signedIn.revision)
}

function authorized(accounts: Stored[], managerOnly = false) {
  const account = current(accounts)
  check(account, 'تکایە دووبارە بچۆ ژوورەوە.', 401)
  check(!managerOnly || account.role === 'manager', forbidden, 403)
  return account
}

// The upgrade only adds accounts. Existing v1 products, receipts and settings stay in place.
// Read the account and register within one transaction so a revoked login cannot commit a sale.
function transact<T>(
  write: boolean,
  run: (accounts: Stored[], state?: State) => T,
  register = false,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error(storageError))
    try {
      const open = indexedDB.open('cashier-sorani', 2)
      open.onerror = fail
      open.onupgradeneeded = (event) => {
        if (event.oldVersion === 0) {
          open.result.createObjectStore('register').put(
            {
              products: seed,
              sales: [],
              settings: { store: 'مارکێتی من', cashier: 'ئارام', phone: '', footer: 'سوپاس بۆ کڕینەکەتان' },
            },
            'current',
          )
        }
        open.result.createObjectStore('accounts').put([], 'list')
      }
      open.onsuccess = () => {
        const db = open.result
        try {
          const tx = db.transaction(
            register ? ['accounts', 'register'] : 'accounts',
            write ? 'readwrite' : 'readonly',
          )
          let result: T
          tx.onabort = fail
          tx.oncomplete = () => resolve(result)
          const users = tx.objectStore('accounts').get('list')
          const data = register ? tx.objectStore('register').get('current') : undefined
          // Requests finish in enqueue order. Run synchronously on the final request.
          const last = data ?? users
          last.onsuccess = () => {
            try {
              check(Array.isArray(users.result) && (!data || data.result), storageError)
              result = run(users.result, data?.result)
              if (write && data) tx.objectStore('register').put(data.result, 'current')
              if (write && !data) tx.objectStore('accounts').put(users.result, 'list')
            } catch (error) {
              tx.abort()
              if (error instanceof Error && !(error instanceof DOMException)) reject(error)
              else fail()
            }
          }
        } catch {
          fail()
        } finally {
          db.close()
        }
      }
    } catch {
      fail()
    }
  })
}

export function withRegister(
  write: boolean,
  managerOnly: boolean,
  run: (state: State, user: Account) => State,
) {
  const ticket = signedIn
  return transact(
    write,
    (accounts, state) => {
      check(state, storageError)
      check(signedIn === ticket, 'تکایە دووبارە بچۆ ژوورەوە.', 401)
      return run(state, publicAccount(authorized(accounts, managerOnly)))
    },
    true,
  )
}

function username(value: unknown) {
  check(typeof value === 'string')
  const key = value.trim().normalize('NFKC').toLowerCase()
  check(
    /^[\p{L}\p{N}_.-]{3,40}$/u.test(key),
    'ناوی بەکارهێنەر دەبێت لە ٣ تا ٤٠ پیت، ژمارە یان هێمای _ . - بێت.',
  )
  return key
}

function password(value: unknown) {
  check(
    typeof value === 'string' && value.length >= 8 && value.length <= 128,
    'وشەی نهێنی دەبێت لە ٨ تا ١٢٨ پیت بێت.',
  )
  return value
}

function login(account: Stored): Session {
  signedIn = { id: account.id, revision: account.revision }
  return { user: publicAccount(account), setup: false }
}

function list(accounts: Stored[]) {
  return { accounts: accounts.map(publicAccount) }
}

export async function authOffline(
  url: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
): Promise<Session | { accounts: Account[] }> {
  if (url === 'logout' && method === 'POST') signedIn = null
  if ((url === 'session' && method === 'GET') || (url === 'logout' && method === 'POST')) {
    return transact(false, (accounts) => {
      const user = current(accounts)
      return { setup: !accounts.length, user: user ? publicAccount(user) : null }
    })
  }
  if (url === 'accounts' && method === 'GET') {
    return transact(false, (accounts) => {
      authorized(accounts, true)
      return list(accounts)
    })
  }

  check(body && typeof body === 'object' && !Array.isArray(body))
  const data = body as Record<string, unknown>
  if (url === 'login' && method === 'POST') {
    const key = username(data.username)
    const account = await transact(false, (accounts) => accounts.find((a) => a.username === key))
    const dummy = { salt: new Uint8Array(16), iterations: 600_000, hash: new Uint8Array(32) }
    const valid = await matches(password(data.password), account?.verifier ?? dummy)
    check(valid && account?.active, loginError, 401)
    // Web Crypto cannot run inside an IndexedDB transaction. Recheck after the password work.
    return transact(false, (accounts) => {
      const fresh = accounts.find((a) => a.id === account.id)
      check(fresh?.active && fresh.revision === account.revision, loginError, 401)
      return login(fresh)
    })
  }
  if (url === 'password' && method === 'POST') {
    const account = await transact(false, (accounts) => authorized(accounts))
    check(await matches(password(data.currentPassword), account.verifier), 'وشەی نهێنی ئێستا هەڵەیە.')
    const next = await verifier(password(data.password))
    const changed = await transact(true, (accounts) => {
      const user = authorized(accounts)
      check(user.id === account.id && user.revision === account.revision, 'تکایە دووبارە بچۆ ژوورەوە.', 401)
      user.verifier = next
      user.revision = crypto.randomUUID()
      return user
    })
    return login(changed)
  }

  if ((url === 'setup' || url === 'accounts') && method === 'POST') {
    const first = url === 'setup'
    const key = username(data.username)
    const role = first ? 'manager' : data.role
    check(role === 'manager' || role === 'cashier')
    check(typeof data.name === 'string' && data.name.trim().length && data.name.trim().length <= 80)
    const name = data.name.trim()
    const validate = (accounts: Stored[]) => {
      if (first) check(!accounts.length, 'هەژماری بەڕێوەبەر پێشتر دروست کراوە.', 409)
      else authorized(accounts, true)
      check(!accounts.some((a) => a.username === key), 'ئەم ناوی بەکارهێنەرە پێشتر بەکارهاتووە.', 409)
    }
    await transact(false, validate)
    const credentials = await verifier(password(data.password))
    const user: Stored = {
      id: crypto.randomUUID(),
      username: key,
      name,
      role,
      active: true,
      verifier: credentials,
      revision: crypto.randomUUID(),
    }
    const result = await transact(true, (accounts) => {
      validate(accounts)
      accounts.push(user)
      return list(accounts)
    })
    return first ? login(user) : result
  }
  const path = /^accounts\/([\w-]+)$/.exec(url)
  if (path && method === 'PUT') {
    check(Object.keys(data).length && Object.keys(data).every((k) => k === 'active' || k === 'password'))
    check(!('active' in data) || typeof data.active === 'boolean')
    const target = (accounts: Stored[]) => {
      const actor = authorized(accounts, true)
      check(actor.id !== path[1], 'ناتوانیت هەژماری خۆت لێرە بگۆڕیت.', 403)
      const user = accounts.find((a) => a.id === path[1])
      check(user, 'هەژمارەکە نەدۆزرایەوە.', 404)
      return user
    }
    await transact(false, target)
    const next = 'password' in data ? await verifier(password(data.password)) : undefined
    return transact(true, (accounts) => {
      const user = target(accounts)
      if (!next && data.active === user.active) return list(accounts)
      if (typeof data.active === 'boolean') user.active = data.active
      if (next) user.verifier = next
      user.revision = crypto.randomUUID()
      return list(accounts)
    })
  }
  throw new Error('داواکارییەکە نەدۆزرایەوە.')
}
