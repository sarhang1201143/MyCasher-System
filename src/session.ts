import type { Account, Session } from './shared'
import { authOffline } from './offline'

export const standalone = import.meta.env.MODE === 'offline'
export const connectionError = standalone
  ? 'نەتوانرا داتاکان بخوێنرێنەوە. فایلەکە لە پەنجەرەی ئاسایی Chrome یان Edge بکەرەوە.'
  : 'پەیوەندی لەگەڵ سێرڤەر پچڕا. دووبارە هەوڵ بدەرەوە.'

export function message(error: unknown) {
  if (error instanceof Error && /\p{Script=Arabic}/u.test(error.message)) return error.message
  return connectionError
}
export const signedOut = (error: unknown) =>
  typeof error === 'object' && error !== null && 'status' in error && error.status === 401
export function expectedUser(id?: string): Record<string, string> {
  return id ? { 'X-Cashier-Id': id } : {}
}

type ResponseData = Session | { accounts: Account[] }
async function call(url: string, body: unknown, method: string, id?: string): Promise<ResponseData> {
  if (standalone) return authOffline(url, body, method)
  const res = await fetch('/api/' + url, {
    method,
    cache: 'no-store',
    headers: { ...expectedUser(id), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json()
  if (!res.ok) throw Object.assign(new Error(data.error || connectionError), { status: res.status })
  return data
}
export async function session(
  action: 'session' | 'setup' | 'login' | 'logout' | 'password',
  data?: unknown,
  id?: string,
): Promise<Session> {
  const response = await call(action, data, action === 'session' ? 'GET' : 'POST', id)
  if (!('user' in response)) throw Error(connectionError)
  return response
}
export async function accounts(id: string, body?: unknown, target?: string): Promise<Account[]> {
  const res = await call(
    target ? 'accounts/' + target : 'accounts',
    body,
    target ? 'PUT' : body ? 'POST' : 'GET',
    id,
  )
  if (!('accounts' in res)) throw Error(connectionError)
  return res.accounts
}
