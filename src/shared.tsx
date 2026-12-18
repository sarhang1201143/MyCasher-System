import { useEffect, useRef, useState, type ReactNode } from 'react'
import { seed } from './seed.js'
import { createPortal } from 'react-dom'
import { X, Package, Search, AlertTriangle } from 'lucide-react'

export type Account = {
  id: string
  name: string
  username: string
  role: 'manager' | 'cashier'
  active: boolean
}
export type Session = { setup: boolean; user: Account | null }

export type Product = {
  id: string
  name: string
  category: string
  image: string
  price: number
  stock: number
  barcode: string
}
export type Settings = { store: string; cashier: string; phone: string; footer: string }
export type Sale = {
  id: number
  createdAt: string
  returnedAt: string | null
  token: string
  cashierId?: string
  settings?: Settings
  items: (Omit<Product, 'stock' | 'category'> & { qty: number })[]
  subtotal: number
  discount: number
  total: number
  method: 'cash' | 'card'
  paid: number
  change: number
}
export type State = { ledger?:import('./ledger').Entry[]; products: Product[]; sales: Sale[]; settings: Settings }
export type Mutate = (
  url: string,
  body?: unknown,
  method?: string,
  stock?: number,
) => Promise<State | undefined>
export type Notify = (message: string, error?: boolean) => void

export function unchangedSamples(products: Product[]) {
  const available = new Map(products.map((p) => [p.id, p]))
  return seed.filter((s) => {
    const p = available.get(s.id)
    return (
      p &&
      s.name === p.name &&
      s.barcode === p.barcode &&
      s.price === p.price &&
      s.stock === p.stock &&
      s.category === p.category &&
      s.image === p.image
    )
  })
}

export const all = 'هەموو'
export const baseCategories = ['خواردنەوە', 'میوە', 'شیرەمەنی', 'نان و کێک', 'سناکس']
export const categories = (products: Product[]) =>
  [...new Set(products.map((p) => p.category))].sort(
    (a, b) => (baseCategories.indexOf(a) + 1 || 100) - (baseCategories.indexOf(b) + 1 || 100),
  )

export const number = (n: number) => n.toLocaleString('en-US')
export function Money({ value }: { value: number }) {
  return (
    <bdi className="money" dir="ltr">
      <span>{number(value)}</span>
      <small dir="rtl">د.ع</small>
    </bdi>
  )
}
export const receiptNo = (id: number) => '#' + String(id).padStart(4, '0')
export const digits = (s: string) => s.replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
const normalize = (s: string) => digits(s).toLowerCase().trim().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
export const matches = (product: Product, query: string) =>
  normalize(product.name).includes(normalize(query)) || normalize(product.barcode).includes(normalize(query))

declare const __PRODUCT_PHOTOS__: Record<string, string>
export function Photo({ product }: { product: Pick<Product, 'image'> }) {
  return product.image ? (
    <img
      src={
        import.meta.env.MODE === 'offline'
          ? (__PRODUCT_PHOTOS__[product.image] ?? product.image)
          : product.image
      }
      alt=""
      draggable={false}
    />
  ) : (
    <Package className="missing-photo" size={32} />
  )
}

export function SearchField({
  query,
  onQuery,
  children,
  inputRef,
  onEnter,
}: {
  query: string
  onQuery: (s: string) => void
  children?: ReactNode
  inputRef?: React.Ref<HTMLInputElement>
  onEnter?: () => void
}) {
  return (
    <div className="searchbox">
      <Search aria-hidden="true" size={22} />
      <input
        type="text"
        aria-label="گەڕان"
        ref={inputRef}
        value={query}
        autoComplete="off"
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onQuery('')
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) onEnter?.()
        }}
        placeholder="گەڕان بە ناوی کاڵا یان بارکۆد..."
      />
      {query && (
        <button type="button" className="icon-btn" onClick={() => onQuery('')} title="سڕینەوەی گەڕان">
          <X size={18} />
        </button>
      )}
      {children}
    </div>
  )
}

export function AmountInput({
  value,
  setValue,
  ...attrs
}: {
  value: string
  setValue: (s: string) => void
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...attrs}
      type="text"
      dir="ltr"
      inputMode="numeric"
      autoComplete="off"
      className={'field amount ' + (attrs.className ?? '')}
      value={value ? number(Number(value)) : ''}
      onChange={(e) => {
        const v = digits(e.target.value).replace(/[,٬\s]/g, '')
        if (/^\d{0,16}$/.test(v) && Number.isSafeInteger(Number(v)))
          setValue(v === '' ? '' : String(Number(v)))
      }}
      onFocus={(e) => e.target.select()}
    />
  )
}

export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const exit = useRef(onClose)
  exit.current = onClose
  useEffect(() => {
    const dialog = ref.current!
    const cancel = (e: Event) => {
      e.preventDefault()
      exit.current()
    }
    dialog.addEventListener('cancel', cancel)
    dialog.showModal()
    dialog.querySelector<HTMLInputElement>('[data-focus]')?.focus()
    return () => {
      dialog.removeEventListener('cancel', cancel)
      dialog.close()
    }
  }, [])
  return createPortal(
    <dialog
      className={'modal' + (wide ? ' wide' : '')}
      aria-label={title}
      ref={ref}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="dialog-inner">
        <header>
          <h2>{title}</h2>
          <button className="icon-btn" type="button" title="داخستن" onClick={onClose}>
            <X size={21} />
          </button>
        </header>
        {children}
      </div>
    </dialog>,
    document.body,
  )
}

export function Confirm({
  title,
  action,
  onClose,
  children,
  onConfirm,
}: {
  title: string
  action: string
  onClose: () => void
  children: ReactNode
  onConfirm: () => void | Promise<void>
}) {
  const [submitting, setSubmitting] = useState(false)
  return (
    <Modal title={title} onClose={() => !submitting && onClose()}>
      <div className="modal-body">
        <div className="confirm-copy">
          <AlertTriangle size={24} />
          <p>{children}</p>
        </div>
        <footer className="actions">
          <button
            className="btn danger"
            disabled={submitting}
            onClick={async () => {
              setSubmitting(true)
              try {
                await onConfirm()
              } finally {
                setSubmitting(false)
              }
            }}
          >
            {action}
          </button>
          <button className="btn" disabled={submitting} onClick={onClose}>
            پاشگەزبوونەوە
          </button>
        </footer>
      </div>
    </Modal>
  )
}
