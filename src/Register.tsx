import { useEffect, useRef, useState } from 'react'
import {
  Apple,
  CupSoda,
  Cookie,
  Croissant,
  Milk,
  LayoutGrid,
  List,
  Plus,
  Minus,
  Heart,
  SearchX,
  ShoppingCart,
  Trash2,
  ArrowRight,
  ChevronLeft,
  BadgePercent,
  Banknote,
  CreditCard,
  Package,
  ScanBarcode,
  Pencil,
  ShoppingBasket,
  Wallet,
} from 'lucide-react'
import {
  unchangedSamples,
  all,
  categories,
  matches,
  digits,
  number,
  type Account,
  Money,
  SearchField,
  Photo,
  Modal,
  Confirm,
  AmountInput,
  type Product,
  type Sale,
  type Mutate,
  type Notify,
} from './shared'
import { seed } from './seed.js'
import { Checkout } from './Payment'

const icons = new Map([
  ['خواردنەوە', CupSoda],
  ['میوە', Apple],
  ['شیرەمەنی', Milk],
  ['نان و کێک', Croissant],
  ['سناکس', Cookie],
])
type Line = { id: string; qty: number }
type Basket = { items: Line[]; discount: number; percent?: number; method: Sale['method']; token: string }
type CartRow = { product: Product; qty: number }
const newToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
const blank = (): Basket => ({ items: [], discount: 0, method: 'cash', token: newToken() })

function stored<T>(key: string, defaultValue: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? defaultValue
  } catch {
    return defaultValue
  }
}
function saveLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* The register remains usable with storage disabled. */
  }
}
function restore(products: Product[], sales: Sale[], basketKey: string, manager: boolean) {
  const saved = stored<Basket | null>(basketKey, null)
  if (saved) return sales.some((s) => s.token === saved.token) ? blank() : saved
  // On a brand-new sample catalog only, show an editable, unsold first basket.
  if (
    manager &&
    !sales.length &&
    products.length === seed.length &&
    unchangedSamples(products).length === seed.length
  ) {
    return {
      ...blank(),
      items: [
        { id: 'sample-1', qty: 2 },
        { id: 'sample-3', qty: 1 },
        { id: 'sample-2', qty: 1 },
      ],
    }
  }
  return blank()
}
function getLines(products: Product[], cart: Basket) {
  const byId = new Map(products.map((p) => [p.id, p]))
  const rows: CartRow[] = []
  for (const line of cart.items) {
    const product = byId.get(line.id)
    if (product?.stock) rows.push({ product, qty: Math.min(product.stock, line.qty) })
  }
  return rows
}
function computeDiscount(cart: Basket, subtotal: number) {
  if (cart.percent) return Math.round((subtotal * cart.percent) / 100)
  return Math.min(subtotal, cart.discount)
}
const sum = (rows: CartRow[]) => rows.reduce((s, r) => s + r.product.price * r.qty, 0)

type Props = {
  products: Product[]
  sales: Sale[]
  mutate: Mutate
  notify: Notify
  user: Account
  openInventory?: () => void
  onPaid: (id: number) => void
}
export function Register({ user, products, sales, mutate, notify, openInventory, onPaid }: Props) {
  const basketKey = 'cashier.basket.v1.' + user.id
  const favKey = 'cashier.favorites.v1.' + user.id
  const [cart, setCart] = useState(() => restore(products, sales, basketKey, user.role === 'manager'))
  const [category, setCategory] = useState('')
  const [favorites, setFavorites] = useState<string[]>(() => stored(favKey, []))
  const [favOnly, setFavOnly] = useState(false)
  const [list, setList] = useState(false)
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState<'clear' | 'discount' | 'pay' | 'scan' | Product>()
  const [mobileCart, setMobileCart] = useState(false)
  const [barcode, setBarcode] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const rows = getLines(products, cart)
  const count = rows.reduce((n, r) => n + r.qty, 0)
  const subtotal = sum(rows)
  const discount = computeDiscount(cart, subtotal)
  const total = subtotal - discount
  const groups = categories(products)
  const visible = products.filter(
    (p) =>
      (!category || p.category === category) && (!favOnly || favorites.includes(p.id)) && matches(p, query),
  )

  useEffect(() => {
    const cleaned = rows.map((r) => ({ id: r.product.id, qty: r.qty }))
    if (JSON.stringify(cleaned) !== JSON.stringify(cart.items) || cart.discount !== discount) {
      setCart({
        ...cart,
        items: cleaned,
        discount,
        percent: cleaned.length ? cart.percent : undefined,
        token: newToken(),
      })
      notify('سەبەتەکە بەپێی بڕی بەردەستی کاڵاکان نوێ کرایەوە.')
    } else saveLocal(basketKey, cart)
  }, [products, cart])
  useEffect(() => {
    saveLocal(favKey, favorites)
  }, [favorites])
  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 760px)')
    const rotate = () => {
      if (!mobile.matches) setMobileCart(false)
    }
    mobile.addEventListener('change', rotate)
    return () => mobile.removeEventListener('change', rotate)
  }, [])
  useEffect(() => {
    if (grid.current) grid.current.scrollTop = 0
  }, [query, category, favOnly, list])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return
      if (e.key === 'F2' || (e.key === '/' && document.activeElement !== searchRef.current)) {
        e.preventDefault()
        setMobileCart(false)
        searchRef.current?.focus()
        searchRef.current?.select()
      }
      if (e.key === 'F9' && count) {
        e.preventDefault()
        setDialog('pay')
      }
      if (e.key === 'Escape') setMobileCart(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [count])

  function update(next: Partial<Basket>) {
    setCart({ ...cart, ...next, token: newToken() })
  }
  function quantity(p: Product, qty: number) {
    if (qty > p.stock) {
      notify('تەنها ' + number(p.stock) + ' دانە لە کۆگادا ماوە.', true)
      return
    }
    const items = cart.items.slice()
    const index = items.findIndex((i) => i.id === p.id)
    if (index < 0) items.push({ id: p.id, qty })
    else if (qty === 0) items.splice(index, 1)
    else items[index] = { id: p.id, qty }
    const subtotalAfter = sum(getLines(products, { ...cart, items }))
    update({
      items,
      discount: computeDiscount(cart, subtotalAfter),
      percent: items.length ? cart.percent : undefined,
    })
  }
  const add = (p: Product) => quantity(p, (cart.items.find((i) => i.id === p.id)?.qty ?? 0) + 1)
  function enter(value: string, scan = false) {
    const code = digits(value).trim()
    if (!code) return
    const match =
      products.find((p) => p.barcode === code) ??
      (!scan && !/^\d+$/.test(code) && visible.length === 1 ? visible[0] : undefined)
    if (!match) {
      searchRef.current?.select()
      notify('کاڵایەک بەم بارکۆدە نەدۆزرایەوە.', true)
      return
    }
    add(match)
    setQuery('')
    setBarcode('')
    if (scan) {
      setDialog(undefined)
      requestAnimationFrame(() => searchRef.current?.focus())
    }
  }
  const checkout = () => setDialog('pay')
  const close = () => setDialog(undefined)
  function clear() {
    setCart(blank())
    close()
    setMobileCart(false)
  }

  return (
    <main className="register">
      <section className="catalog" aria-label="کاڵاکان" inert={mobileCart || undefined}>
        <div className="catalog-top">
          <SearchField query={query} onQuery={setQuery} inputRef={searchRef} onEnter={() => enter(query)}>
            <button
              className="scan"
              title="خوێندنەوەی بارکۆد"
              aria-label="خوێندنەوەی بارکۆد"
              onClick={() => {
                setBarcode('')
                setDialog('scan')
              }}
            >
              <ScanBarcode size={24} />
            </button>
          </SearchField>
          <div className="views">
            <button title="پیشاندانی تۆڕ" aria-pressed={!list} onClick={() => setList(false)}>
              <LayoutGrid size={20} />
            </button>
            <button title="پیشاندانی لیست" aria-pressed={list} onClick={() => setList(true)}>
              <List size={21} />
            </button>
          </div>
          <button
            className="fav-toggle"
            aria-label="دڵخوازەکان"
            title="دڵخوازەکان"
            aria-pressed={favOnly}
            onClick={() => setFavOnly(!favOnly)}
          >
            <Heart size={21} fill={favOnly ? 'currentColor' : 'none'} />
          </button>
        </div>
        <div className="categories">
          {['', ...groups].map((group) => {
            const Icon = group ? (icons.get(group) ?? Package) : LayoutGrid
            return (
              <button
                key={group}
                aria-pressed={category === group}
                onClick={(e) => {
                  setCategory(group)
                  e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' })
                }}
              >
                <Icon size={19} />
                {group || all}
              </button>
            )
          })}
        </div>
        <div className="catalog-scroll" ref={grid}>
          {visible.length ? (
            <div className={'product-grid' + (list ? ' list' : '')}>
              {visible.map((p) => {
                const fav = favorites.includes(p.id)
                return (
                  <article key={p.id} className={'product' + (!p.stock ? ' unavailable' : '')}>
                    <button
                      className="product-add"
                      aria-label={'زیادکردنی ' + p.name}
                      disabled={!p.stock}
                      onClick={() => add(p)}
                    >
                      <div className="product-photo">
                        <Photo product={p} />
                      </div>
                      <div className="product-info">
                        <span className="product-name" title={p.name}>
                          {p.name}
                        </span>
                        {list && (
                          <small>
                            {p.category} · {number(p.stock)} دانە
                          </small>
                        )}
                        <Money value={p.price} />
                      </div>
                      {p.stock ? (
                        <span className="product-plus">
                          <Plus size={19} strokeWidth={2.35} />
                        </span>
                      ) : (
                        <small className="soldout">تەواو بووە</small>
                      )}
                    </button>
                    <button
                      className="heart"
                      aria-label={'دڵخواز ' + p.name}
                      aria-pressed={fav}
                      onClick={() =>
                        setFavorites(fav ? favorites.filter((id) => id !== p.id) : [...favorites, p.id])
                      }
                    >
                      <Heart size={18} fill={fav ? 'currentColor' : 'none'} />
                    </button>
                  </article>
                )
              })}
            </div>
          ) : (
            <div className="empty">
              {favOnly ? <Heart /> : <SearchX />}
              <h3>
                {!products.length
                  ? 'هیچ کاڵایەک نییە'
                  : favOnly && !favorites.length
                    ? 'هێشتا کاڵات بۆ دڵخواز زیاد نەکردووە'
                    : 'هیچ کاڵایەک نەدۆزرایەوە'}
              </h3>
              {products.length ? (
                <button
                  className="btn"
                  onClick={() => {
                    setFavOnly(false)
                    setQuery('')
                    setCategory('')
                  }}
                >
                  هەموو کاڵاکان
                </button>
              ) : (
                openInventory && (
                  <button className="btn primary" onClick={openInventory}>
                    زیادکردنی کاڵا
                  </button>
                )
              )}
            </div>
          )}
        </div>
      </section>

      <button className="mobile-basket" onClick={() => setMobileCart(true)}>
        <span>
          <ShoppingCart size={21} />
          سەبەتە <b>{count}</b>
        </span>
        <span>
          <Money value={total} />
          <ChevronLeft size={18} />
        </span>
      </button>
      <aside className={'basket panel' + (mobileCart ? ' open' : '')}>
        <div className="basket-header">
          <button className="icon-btn mobile-back" title="گەڕانەوە" onClick={() => setMobileCart(false)}>
            <ArrowRight />
          </button>
          <ShoppingCart size={23} />
          <h2>سەبەتەی کڕین</h2>
          <span className="count">{count}</span>
          <button
            className="icon-btn delete"
            disabled={!count}
            title="بەتاڵکردنەوەی سەبەتە"
            onClick={() => setDialog('clear')}
          >
            <Trash2 size={19} />
          </button>
        </div>
        <div className="cart-lines">
          {rows.length ? (
            rows.map(({ product: p, qty }) => (
              <div className="cart-row" key={p.id}>
                <div className="thumb">
                  <Photo product={p} />
                </div>
                <div className="line-info">
                  <strong title={p.name}>{p.name}</strong>
                  <Money value={p.price * qty} />
                </div>
                <div className="stepper" dir="ltr">
                  <button aria-label={'کەمکردنەوەی ' + p.name} onClick={() => quantity(p, qty - 1)}>
                    <Minus size={16} />
                  </button>
                  <button className="qty" aria-label={'بڕی ' + p.name} onClick={() => setDialog(p)}>
                    {qty}
                  </button>
                  <button
                    disabled={qty >= p.stock}
                    aria-label={'زیادکردنی یەک ' + p.name}
                    onClick={() => quantity(p, qty + 1)}
                  >
                    <Plus size={16} />
                  </button>
                </div>
              </div>
            ))
          ) : (
            <div className="empty cart-empty">
              <div>
                <ShoppingBasket size={32} />
              </div>
              <h3>سەبەتە بەتاڵە</h3>
              <p>بۆ زیادکردنی کاڵا، کلیکی لەسەر بکە.</p>
            </div>
          )}
        </div>
        <div className="summary">
          <div className="summary-line">
            <span>کۆی نرخ</span>
            <Money value={subtotal} />
          </div>
          <button className="summary-line discount" onClick={() => setDialog('discount')} disabled={!count}>
            <span>
              <BadgePercent size={18} />
              داشکاندن{cart.percent ? <bdi dir="ltr">{cart.percent}%</bdi> : null}
            </span>
            <span>
              <Money value={discount} />
              <Pencil size={14} />
            </span>
          </button>
          <div className="grand">
            <strong>کۆی گشتی</strong>
            <Money value={total} />
          </div>
          <div className="methods">
            <button aria-pressed={cart.method === 'cash'} onClick={() => update({ method: 'cash' })}>
              <Banknote size={21} />
              کاش
            </button>
            <button aria-pressed={cart.method === 'card'} onClick={() => update({ method: 'card' })}>
              <CreditCard size={20} />
              کارت
            </button>
          </div>
          <button className="checkout" disabled={!count} onClick={checkout}>
            <Wallet size={21} />
            پارەدان<kbd>F9</kbd>
          </button>
        </div>
      </aside>
      {dialog === 'clear' && (
        <Confirm title="بەتاڵکردنەوەی سەبەتە" action="بەتاڵکردنەوە" onConfirm={clear} onClose={close}>
          دڵنیایت دەتەوێت هەموو کاڵاکان لە سەبەتەکە لاببەیت؟
        </Confirm>
      )}
      {dialog === 'scan' && (
        <Modal title="خوێندنەوەی بارکۆد" onClose={close}>
          <form
            className="modal-body form"
            onSubmit={(e) => {
              e.preventDefault()
              enter(barcode, true)
            }}
          >
            <label>
              بارکۆد بسکێنە یان ژمارەکەی بنووسە
              <input
                className="field"
                dir="ltr"
                data-focus
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                maxLength={64}
                required
              />
            </label>
            <button className="btn primary">
              <ScanBarcode size={20} />
              زیادکردن بۆ سەبەتە
            </button>
          </form>
        </Modal>
      )}
      {dialog === 'discount' && (
        <Adjustment
          initial={cart.percent ?? discount}
          rate={!!cart.percent}
          max={subtotal}
          close={close}
          apply={(discount, percent) => {
            update({ discount, percent })
            close()
          }}
        />
      )}
      {typeof dialog === 'object' && (
        <Adjustment
          product={dialog}
          max={dialog.stock}
          initial={rows.find((r) => r.product.id === dialog.id)?.qty ?? 1}
          apply={(n) => {
            quantity(dialog, n)
            close()
          }}
          close={close}
        />
      )}
      {dialog === 'pay' && (
        <Checkout
          {...{ discount, total, mutate, close, count }}
          items={rows.map(({ product: p, qty }) => ({ id: p.id, price: p.price, qty }))}
          method={cart.method}
          token={cart.token}
          done={(sale) => {
            clear()
            setQuery('')
            onPaid(sale.id)
          }}
        />
      )}
    </main>
  )
}

function Adjustment({
  initial,
  rate = false,
  max,
  product,
  close,
  apply,
}: {
  initial: number
  rate?: boolean
  max: number
  product?: Product
  close: () => void
  apply: (n: number, percent?: number) => void
}) {
  const [entry, setEntry] = useState(initial ? String(initial) : '')
  const [percent, setPercent] = useState(rate)
  const value = Number(entry)
  const amount = percent ? Math.round((max * value) / 100) : value
  const ok = percent ? value <= 100 : value <= max
  return (
    <Modal title={product ? 'بڕی کاڵا' : 'داشکاندن'} onClose={close}>
      <form
        className="modal-body form"
        onSubmit={(e) => {
          e.preventDefault()
          if (ok) apply(amount, percent && value ? value : undefined)
        }}
      >
        {!product && (
          <div className="methods">
            <button
              type="button"
              aria-pressed={!percent}
              onClick={() => {
                setEntry('')
                setPercent(false)
              }}
            >
              دینار
            </button>
            <button
              type="button"
              aria-pressed={percent}
              onClick={() => {
                setEntry('')
                setPercent(true)
              }}
            >
              ڕێژە ٪
            </button>
          </div>
        )}
        <label>
          {product
            ? product.name + ' · ' + number(max) + ' دانە بەردەستە'
            : percent
              ? 'ڕێژەی داشکاندن ٪'
              : 'بڕی داشکاندن (د.ع)'}
          <AmountInput data-focus value={entry} setValue={setEntry} required placeholder="0" />
        </label>
        {!ok ? (
          <p className="warning">زۆرترین بڕی ڕێگەپێدراو {percent ? '100%' : number(max)} ـە.</p>
        ) : (
          <div className="summary-line">
            <span>کۆی گشتی</span>
            <Money value={product ? amount * product.price : max - amount} />
          </div>
        )}
        <footer className="actions">
          <button className="btn primary" disabled={!entry || !ok}>
            جێبەجێکردن
          </button>
          <button type="button" className="btn" onClick={() => apply(0)}>
            {product ? 'لابردن لە سەبەتە' : 'لابردنی داشکاندن'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
