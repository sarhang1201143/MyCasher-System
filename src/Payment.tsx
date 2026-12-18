import { useState } from 'react'
import { Banknote, Check, CheckCircle2, CreditCard, Printer, RotateCcw } from 'lucide-react'
import {
  AmountInput,
  Confirm,
  Modal,
  Money,
  number,
  receiptNo,
  type Sale,
  type Mutate,
  type Notify,
  type Settings,
} from './shared'

type CheckoutProps = {
  count: number
  discount: number
  total: number
  method: Sale['method']
  items: { id: string; price: number; qty: number }[]
  token: string
  mutate: Mutate
  close: () => void
  done: (sale: Sale) => void
}

export function Checkout({
  count,
  discount,
  total,
  method,
  items,
  token,
  mutate,
  close,
  done,
}: CheckoutProps) {
  const cash = method === 'cash'
  const [paid, setPaid] = useState(String(total))
  const [busy, setBusy] = useState(false)
  const change = Number(paid) - total
  const presets = [total, ...[1000, 5000, 10000, 25000, 50000].filter((x) => x > total)]
  if (presets.length === 1 && total % 5000) presets.push(Math.ceil(total / 5000) * 5000)
  async function submit() {
    if (change < 0 || busy || !paid) return
    setBusy(true)
    const state = await mutate('sales', { items, token, discount, method, paid: Number(paid) })
    setBusy(false)
    if (state) {
      const match = state.sales.find((s) => s.token === token)
      if (match) done(match)
      else close()
    }
  }
  return (
    <Modal title="پارەدان" onClose={() => !busy && close()}>
      <form
        className="modal-body form"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="pay-overview">
          <div className="summary-line">
            <span>سەبەتەی کڕین · {count} دانە</span>
            <span>
              {cash ? (
                <>
                  <Banknote size={19} />
                  کاش
                </>
              ) : (
                <>
                  <CreditCard size={19} />
                  کارت
                </>
              )}
            </span>
          </div>
          <div className="grand">
            <strong>کۆی گشتی</strong>
            <Money value={total} />
          </div>
        </div>
        {cash ? (
          <div>
            <label>
              پارەی وەرگیراو (د.ع)
              <AmountInput data-focus value={paid} setValue={setPaid} placeholder="0" required />
            </label>
            <div className="presets">
              {presets.slice(0, 4).map((v, i) => (
                <button key={v} className="btn" type="button" onClick={() => setPaid(String(v))}>
                  {i ? number(v) : 'پارەی تەواو'}
                </button>
              ))}
            </div>
            <div className={'summary-line change' + (change < 0 ? ' warning' : '')}>
              <span>{change < 0 ? 'پارەی کەمە' : 'پارەی گەڕاوە'}</span>
              <Money value={Math.abs(change)} />
            </div>
          </div>
        ) : (
          <p className="hint">
            دوای وەرگرتنی پارە بە ئامێری کارت، فرۆشتنەکە پشتڕاست بکەرەوە. ئەم سیستەمە خۆی پارە لە کارت
            ناکێشێت.
          </p>
        )}
        <button className="btn primary pay-confirm" disabled={change < 0 || busy || !paid}>
          <Check size={20} />
          پشتڕاستکردنەوەی فرۆشتن
        </button>
      </form>
    </Modal>
  )
}

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
type ReceiptProps = {
  manager: boolean
  sale: Sale
  fresh: boolean
  settings: Settings
  mutate: Mutate
  notify: Notify
  close: () => void
}
export function Receipt({ manager, sale, fresh, settings, mutate, notify, close }: ReceiptProps) {
  const [returning, setReturning] = useState(false)
  const no = receiptNo(sale.id)
  const cash = sale.method === 'cash'
  return (
    <>
      <Modal title={fresh ? 'فرۆشتنەکە تەواو بوو' : 'وردەکاریی پسووڵە'} onClose={close}>
        <div className="modal-body receipt-body">
          {fresh && (
            <div className="success">
              <CheckCircle2 size={23} />
              {cash ? (
                <span>
                  پارەی گەڕاوە <Money value={sale.change} />
                </span>
              ) : (
                'پارەدان بە کارت تۆمار کرا'
              )}
            </div>
          )}
          <div className="receipt">
            <h2>{settings.store}</h2>
            {settings.phone && <p dir="ltr">{settings.phone}</p>}
            <p>
              پسووڵە <bdi dir="ltr">{no}</bdi>
            </p>
            {sale.returnedAt && (
              <p className="refund-label">
                گەڕێنرایەوە · <bdi dir="ltr">{dateTime(sale.returnedAt)}</bdi>
              </p>
            )}
            <div className="receipt-meta">
              <span>کاشێر · {settings.cashier}</span>
              <bdi dir="ltr">{dateTime(sale.createdAt)}</bdi>
            </div>
            <div className="receipt-items">
              {sale.items.map((p) => (
                <div className="receipt-item" key={p.id}>
                  <div>
                    <strong>{p.name}</strong>
                    <small dir="ltr">
                      {number(p.qty)} × {number(p.price)}
                    </small>
                  </div>
                  <Money value={p.qty * p.price} />
                </div>
              ))}
            </div>
            <div className="summary-line">
              <span>کۆی نرخ</span>
              <Money value={sale.subtotal} />
            </div>
            <div className="summary-line">
              <span>داشکاندن</span>
              <Money value={sale.discount} />
            </div>
            <div className="summary-line receipt-total">
              <strong>کۆی گشتی</strong>
              <Money value={sale.total} />
            </div>
            <div className="summary-line">
              <span>پارەدراو بە {cash ? 'کاش' : 'کارت'}</span>
              <Money value={sale.paid} />
            </div>
            {cash && (
              <div className="summary-line">
                <span>پارەی گەڕاوە</span>
                <Money value={sale.change} />
              </div>
            )}
            {settings.footer && <p className="receipt-footer">{settings.footer}</p>}
          </div>
          <footer className="actions">
            <button className="btn primary" onClick={() => window.print()}>
              <Printer size={19} />
              چاپکردن
            </button>
            {fresh ? (
              <button className="btn" onClick={close}>
                فرۆشتنی نوێ
              </button>
            ) : (
              manager &&
              !sale.returnedAt && (
                <button className="btn refund" onClick={() => setReturning(true)}>
                  <RotateCcw size={17} />
                  گەڕاندنەوە
                </button>
              )
            )}
          </footer>
        </div>
      </Modal>
      {manager && returning && (
        <Confirm
          title="گەڕاندنەوەی پسووڵە"
          action="گەڕاندنەوە"
          onClose={() => setReturning(false)}
          onConfirm={async () => {
            if (await mutate('sales/' + sale.id + '/return')) {
              setReturning(false)
              notify('پسووڵەکە گەڕێنرایەوە')
            }
          }}
        >
          پسووڵەی <bdi dir="ltr">{no}</bdi> بە بڕی <Money value={sale.total} /> بگەڕێنرێتەوە؟ هەموو کاڵاکان
          دەگەڕێنەوە بۆ کۆگا. پارەکە بە جیا بدەرەوە بە کڕیار.
        </Confirm>
      )}
    </>
  )
}
