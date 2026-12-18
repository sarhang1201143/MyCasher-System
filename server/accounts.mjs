import { randomUUID, randomBytes, pbkdf2Sync, timingSafeEqual } from 'node:crypto'
import { check, text } from './validation.mjs'

const invalidUser = 'ناوی بەکارهێنەر دەبێت لە ٣ تا ٤٠ پیت بێت و بۆشایی تێدا نەبێت.'
const badLogin = 'ناوی بەکارهێنەر یان وشەی نهێنی هەڵەیە.'
const passwordError = 'وشەی نهێنی دەبێت لە ٨ تا ١٢٨ پیت بێت.'
const dummySalt = randomBytes(16)
const fields = 'id, name, username, role, active'
export const maxAge = 12 * 60 * 60

function usernameOf(value) {
  check(typeof value === 'string', invalidUser)
  const username = value.trim().normalize('NFKC').toLowerCase()
  check(/^[\p{L}\p{N}_.-]{3,40}$/u.test(username), invalidUser)
  return username
}

function derive(password, salt) {
  return pbkdf2Sync(password, salt, 600000, 32, 'sha256')
}

function newPassword(password) {
  check(typeof password === 'string' && password.length >= 8 && password.length <= 128, passwordError)
  const salt = randomBytes(16)
  return { salt, hash: derive(password, salt) }
}

function matches(account, password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) return false
  const digest = derive(password, account?.salt ?? dummySalt)
  return account && timingSafeEqual(account.hash, digest)
}

function publicUser(row) {
  if (!row) return null
  const { id, name, username, role, active } = row
  return { id, name, username, role, active: Boolean(active) }
}

export function createAccounts(db, transaction) {
  db.exec(`CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, username TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK(role IN ('manager','cashier')),
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
      salt BLOB NOT NULL, hash BLOB NOT NULL, revision INTEGER NOT NULL DEFAULT 1
    ) STRICT`)

  // Session tokens never enter SQLite or an exported backup. The revision also
  // invalidates sessions in another process using the same database.
  const sessions = new Map()
  const failures = new Map()
  const setup = () => !db.prepare('SELECT 1 FROM accounts LIMIT 1').get()
  const find = (id) => db.prepare('SELECT * FROM accounts WHERE id=?').get(id)

  function create(data, first = false) {
    return transaction(() => {
      if (first) check(setup(), 'هەژماری بەڕێوەبەر پێشتر دروست کراوە.', 409)
      const role = first ? 'manager' : data.role
      check(role === 'manager' || role === 'cashier')
      const username = usernameOf(data.username)
      check(
        !db.prepare('SELECT 1 FROM accounts WHERE username=?').get(username),
        'ئەم ناوی بەکارهێنەرە پێشتر بەکارهاتووە.',
        409,
      )
      const name = text(data.name, 80)
      const { hash, salt } = newPassword(data.password)
      const id = randomUUID()
      db.prepare('INSERT INTO accounts (id,name,username,role,salt,hash) VALUES (?,?,?,?,?,?)').run(
        id,
        name,
        username,
        role,
        salt,
        hash,
      )
      return find(id)
    })
  }

  function login(data, peer) {
    const now = Date.now()
    const recent = (failures.get(peer) ?? []).filter((time) => time > now - 60_000)
    check(recent.length < 12, 'هەوڵی زۆر دراوە. تکایە دوای خولەکێک هەوڵ بدەرەوە.', 429)
    const user = db.prepare('SELECT * FROM accounts WHERE username=?').get(usernameOf(data.username))
    if (!matches(user, data.password) || !user.active) {
      failures.set(peer, [...recent, now])
      check(false, badLogin, 401)
    }
    failures.delete(peer)
    return user
  }

  function update(actor, id, data, self = false) {
    return transaction(() => {
      const target = find(id)
      check(target, 'هەژمارەکە نەدۆزرایەوە.', 404)
      if (self) {
        check(matches(target, data.currentPassword), 'وشەی نهێنی ئێستا هەڵەیە.')
        check(data.password !== undefined && data.active === undefined)
      } else {
        check(actor.id !== id, 'ناتوانیت لێرە هەژماری خۆت بگۆڕیت.', 403)
        check(Object.keys(data).every((k) => k === 'active' || k === 'password'))
        check(data.active !== undefined || data.password !== undefined)
      }
      check(data.active === undefined || typeof data.active === 'boolean')
      const active = data.active === undefined ? target.active : Number(data.active)
      if (active === target.active && data.password === undefined) return target
      const { salt, hash } = data.password === undefined ? target : newPassword(data.password)
      db.prepare('UPDATE accounts SET active=?, salt=?, hash=?, revision=revision+1 WHERE id=?').run(
        active,
        salt,
        hash,
        id,
      )
      return find(id)
    })
  }

  function current(token) {
    const session = sessions.get(token)
    if (!session) return null
    const user = db
      .prepare(`SELECT ${fields} FROM accounts WHERE id=? AND revision=? AND active=1`)
      .get(session.id, session.revision)
    if (user && session.until > Date.now()) return publicUser(user)
    sessions.delete(token)
    return null
  }

  function rotate(token, user) {
    sessions.delete(token)
    const now = Date.now()
    for (const [key, session] of sessions) if (session.until <= now) sessions.delete(key)
    if (!user) return ''
    const next = randomBytes(32).toString('base64url')
    sessions.set(next, { id: user.id, revision: user.revision, until: now + maxAge * 1000 })
    return next
  }

  return {
    setup,
    create,
    login,
    current,
    rotate,
    changePassword: (actor, data) => update(actor, actor.id, data, true),
    update: (actor, id, data) => update(actor, id, data),
    list: () => db.prepare(`SELECT ${fields} FROM accounts ORDER BY rowid`).all().map(publicUser),
  }
}
