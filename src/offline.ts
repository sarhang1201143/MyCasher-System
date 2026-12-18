import { post, balance, type Entry } from './ledger.js'
import { seed } from './seed.js'
import {
  unchangedSamples,
  type Account,
  type Product,
  type Sale,
  type Settings,
  type State,
} from './shared'
import { withRegister } from './offlineAuth'
export { authOffline } from './offlineAuth'

const invalid = 'تکایە زانیارییەکان بپشکنەوە.'
const missing = 'ئەم کاڵایە بەردەست نییە.'
const duplicate = 'ئەم بارکۆدە بۆ کاڵایەکی تر بەکارهاتووە.'
const maxStock = 1_000_000
const maxPrice = 1_000_000_000

function check(ok: unknown, message = invalid): asserts ok {
  if (!ok) throw new Error(message)
}

function record(value: unknown): Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value))
  return value as Record<string, unknown>
}

function text(value: unknown, max: number, optional = false) {
  check(
    typeof value === 'string' &&
      (optional || value.trim()) &&
      value.trim().length <= max,
  )
  return value.trim()
}

function slug(value: unknown) {
  check(
    typeof value === 'string' &&
      /^[\w-]{1,100}$/.test(value) &&
      !(value in Object.prototype),
  )
  return value
}

function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER) {
  check(
    typeof value === 'number' &&
      Number.isSafeInteger(value) &&
      value >= min &&
      value <= max,
    'تکایە ژمارەیەکی تەواو و دروست بنووسە.',
  )
  return value
}

function timestamp(value: unknown) {
  check(
    typeof value === 'string' &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString() === value,
  )
  return value
}

function settings(value: unknown): Settings {
  const data = record(value)
  return {
    store: text(data.store, 80),
    cashier: text(data.cashier, 80),
    phone: text(data.phone, 40, true),
    footer: text(data.footer, 200, true),
  }
}

function photo(value: unknown) {
  const message =
    'وێنەکە دەبێت JPG، PNG یان WebP بێت و قەبارەکەی لە ٥١٢ کیلۆبایت زیاتر نەبێت.'
  check(typeof value === 'string' && value.length < 700000, message)
  if (value === '' || seed.some((p) => p.image === value)) return value
  const match =
    /^data:image\/(jpeg|png|webp);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(value)
  check(match && match[2].length % 4 === 0, message)
  const bytes = atob(match[2])
  check(bytes.length <= 512 * 1024 && btoa(bytes) === match[2], message)
  check(
    (match[1] === 'png' && bytes.startsWith('\x89PNG\r\n\x1a\n')) ||
      (match[1] === 'jpeg' && bytes.startsWith('\xff\xd8\xff')) ||
      (match[1] === 'webp' &&
        bytes.startsWith('RIFF') &&
        bytes.slice(8, 12) === 'WEBP'),
    message,
  )
  return value
}

function product(data: Record<string, unknown>, id: string): Product {
  return {
    id,
    name: text(data.name, 100),
    category: text(data.category, 40),
    price: integer(data.price, 1, maxPrice),
    stock: integer(data.stock, 0, maxStock),
    barcode: text(data.barcode, 64, true),
    image: photo(data.image),
  }
}

function order(data: Record<string, unknown>) {
  const { items, method } = data
  check(method === 'cash' || method === 'card')
  check(Array.isArray(items) && items.length >= 1 && items.length <= 1000)
  const ids = new Set<string>()
  let subtotal = 0
  const lines = items.map((value) => {
    const item = record(value)
    const id = slug(item.id)
    check(!ids.has(id))
    ids.add(id)
    const qty = integer(item.qty, 1, maxStock)
    const price = integer(item.price, 1, maxPrice)
    subtotal = integer(subtotal + qty * price)
    return { id, price, qty }
  })
  const paid = integer(data.paid)
  const discount = integer(data.discount)
  check(discount <= subtotal, 'داشکاندن نابێت لە کۆی گشتی زیاتر بێت.')
  const total = subtotal - discount
  check(
    method === 'cash' ? paid >= total : paid === total,
    'بڕی پارەی دراو دروست نییە.',
  )
  return {
    lines,
    token: slug(data.token),
    method,
    paid,
    subtotal,
    discount,
    total,
    change: paid - total,
  } as const
}

function checkout(state: State, data: Record<string, unknown>, user: Account) {
  const { lines, ...payment } = order(data)
  const prior = state.sales.find((s) => s.token === payment.token)
  if (prior) {
    check(
      prior.cashierId === user.id &&
        prior.paid === payment.paid &&
        prior.method === payment.method &&
        prior.discount === payment.discount &&
        prior.items.length === lines.length &&
        lines.every(
          ({ id, price, qty }, i) =>
            prior.items[i].id === id &&
            prior.items[i].price === price &&
            prior.items[i].qty === qty,
        ),
      'ئەم ژمارەی فرۆشتنە پێشتر بەکارهاتووە.',
    )
    return
  }
  const products = new Map(state.products.map((p) => [p.id, p]))
  const items = lines.map((line) => {
    const p = products.get(line.id)
    check(p, missing)
    check(p.price === line.price, 'نرخی کاڵا گۆڕاوە. تکایە پەڕەکە نوێ بکەرەوە.')
    check(p.stock >= line.qty, 'بڕی ئەم کاڵایە لە کۆگا بەس نییە.')
    p.stock -= line.qty
    return { ...line, name: p.name, barcode: p.barcode, image: '' }
  })
  state.sales.unshift({
    ...payment,
    items,
    settings: { ...state.settings, cashier: user.name },
    cashierId: user.id,
    id: integer((state.sales[0]?.id ?? 0) + 1, 1),
    createdAt: new Date().toISOString(),
    returnedAt: null,
  })
}

function restore(data: Record<string, unknown>): State {
  check(Array.isArray(data.products) && Array.isArray(data.sales))
  const ids = new Set<string>()
  const barcodes = new Set<string>()
  const products = data.products.map((value) => {
    const item = record(value)
    const p = product(item, slug(item.id))
    check(!ids.has(p.id) && (!p.barcode || !barcodes.has(p.barcode)))
    ids.add(p.id)
    barcodes.add(p.barcode)
    return p
  })
  const tokens = new Set<string>()
  const sales = data.sales.map((value, index, all): Sale => {
    const s = record(value)
    const { lines, ...payment } = order(s)
    check(s.id === all.length - index && !tokens.has(payment.token))
    tokens.add(payment.token)
    check(
      s.subtotal === payment.subtotal &&
        s.total === payment.total &&
        s.change === payment.change,
    )
    const createdAt = timestamp(s.createdAt)
    const returnedAt = s.returnedAt === null ? null : timestamp(s.returnedAt)
    const raw = s.items as unknown[]
    const items = lines.map((line, i) => {
      const item = record(raw[i])
      return {
        ...line,
        name: text(item.name, 100),
        barcode: text(item.barcode, 64, true),
        image: photo(item.image),
      }
    })
    return {
      ...payment,
      items,
      createdAt,
      returnedAt,
      id: s.id,
      ...(s.cashierId === undefined ? {} : { cashierId: slug(s.cashierId) }),
      ...(s.settings === undefined ? {} : { settings: settings(s.settings) }),
    }
  })
  const ledger: Entry[] = []
  if (data.ledger !== undefined) {
    check(Array.isArray(data.ledger))
    for (const raw of [...data.ledger].reverse()) {
      const row = record(raw)
      post(
        ledger,
        { ...row, amount: Math.abs(Number(row.amount)) },
        products,
        sales.map((s) => ({ ...s, returnedAt: null })),
        true,
      )
    }
  }
  return { products, sales, ledger, settings: settings(data.settings) }
}

function change(
  state: State,
  user: Account,
  url: string,
  body: unknown,
  method: string,
  stock?: number,
) {
  const path = /^products\/([\w-]+)$/.exec(url)
  const refund = /^sales\/(\d+)\/return$/.exec(url)
  if (method === 'POST' && url === 'restore') {
    try {
      Object.assign(state, restore(record(body)))
    } catch {
      throw new Error('فایلی پاشەکەوتەکە دروست نییە. هیچ داتایەک نەگۆڕا.')
    }
  } else if (url === 'journal' && method === 'POST') {
    post((state.ledger ??= []), body, state.products, state.sales)
  } else if (method === 'PUT' && url === 'settings') {
    state.settings = settings({
      ...record(body),
      cashier: state.settings.cashier,
    })
  } else if (method === 'POST' && url === 'sales') {
    checkout(state, record(body), user)
  } else if (method === 'POST' && refund) {
    const sale = state.sales.find((s) => s.id === Number(refund[1]))
    check(sale, 'ئەم پسووڵەیە نەدۆزرایەوە.')
    check(
      !state.ledger?.some(
        (x) => x.bill === sale.id && balance(state.ledger!, x.party!) > 0,
      ),
      'سەرەتا قەرزی کڕیار یەکلایی بکەرەوە.',
    )
    check(!sale.returnedAt, 'ئەم پسووڵەیە پێشتر گەڕێنراوەتەوە.')
    for (const item of sale.items) {
      const p = state.products.find((p) => p.id === item.id)
      if (!p) continue // A retired product must not restock a new product sharing its barcode.
      check(
        p.stock + item.qty <= maxStock,
        'گەڕاندنەوە بڕی کاڵا لە سنووری ڕێگەپێدراو زیاتر دەکات.',
      )
      p.stock += item.qty
    }
    sale.returnedAt = new Date().toISOString()
  } else if (method === 'POST' && url === 'archive-samples') {
    const ids = record(body).ids
    check(
      Array.isArray(ids) &&
        ids.length &&
        ids.length <= seed.length &&
        new Set(ids).size === ids.length,
    )
    const valid = new Set(unchangedSamples(state.products).map((p) => p.id))
    check(
      ids.every((id) => slug(id).startsWith('sample-') && valid.has(id)),
      'کاڵا نموونەییەکان گۆڕاون. تکایە پەڕەکە نوێ بکەرەوە.',
    )
    state.products = state.products.filter((p) => !ids.includes(p.id))
  } else if (
    (method === 'POST' && url === 'products') ||
    (path && (method === 'PUT' || method === 'DELETE'))
  ) {
    const index = path
      ? state.products.findIndex((p) => p.id === path[1])
      : state.products.length
    check(index !== -1, missing)
    check(
      !path || stock === undefined || stock === state.products[index].stock,
      'بڕی کاڵا گۆڕاوە. تکایە پەڕەکە نوێ بکەرەوە.',
    )
    if (method === 'DELETE') state.products.splice(index, 1)
    else {
      const data = record(body)
      const id =
        path?.[1] ??
        Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
          b.toString(16).padStart(2, '0'),
        ).join('')
      const next = product(
        { ...data, image: data.image ?? '', barcode: data.barcode ?? '' },
        id,
      )
      check(
        !next.barcode ||
          !state.products.some(
            (p) => p.id !== id && p.barcode === next.barcode,
          ),
        duplicate,
      )
      state.products[index] = next
    }
  } else throw new Error('داواکارییەکە نەدۆزرایەوە.')
}

function visible(state: State, user: Account): State {
  const sales =
    user.role === 'manager'
      ? state.sales
      : state.sales.filter((s) => s.cashierId === user.id)
  return {
    ledger: user.role === 'manager' ? state.ledger : undefined,
    products: state.products,
    sales: sales.map((s) =>
      s.settings ? s : { ...s, settings: state.settings },
    ),
    settings: { ...state.settings, cashier: user.name },
  }
}

export function readOffline(): Promise<State> {
  return withRegister(false, false, visible)
}

export function backupOffline(): Promise<State> {
  return withRegister(false, true, ({ products, sales, settings, ledger }) => ({
    products,
    sales,
    settings,
    ledger,
  }))
}

export function changeOffline(
  url: string,
  body: unknown,
  method: string,
  stock?: number,
): Promise<State> {
  const managerOnly = !(method === 'POST' && url === 'sales')
  return withRegister(true, managerOnly, (state, user) => {
    change(state, user, url, body, method, stock)
    return visible(state, user)
  })
}
