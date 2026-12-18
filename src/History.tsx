import { useEffect, useState } from 'react'
import {
  Banknote,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Download,
  ReceiptText,
  Search,
  ShoppingBasket,
  Undo2,
  Wallet,
  X,
} from 'lucide-react'
import { type Sale, Money, receiptNo, digits, number as formatCount } from './shared'
import './history.css'

type Props = { sales: Sale[]; openReceipt: (sale: Sale) => void }
type Entry = { sale: Sale; time: string; refund: boolean }
const methodNames = { cash: 'کاش', card: 'کارت' }
const periods = {
  today: 'ئەمڕۆ',
  yesterday: 'دوێنێ',
  week: '7 ڕۆژی ڕابردوو',
  month: '30 ڕۆژی ڕابردوو',
  all: 'هەموو کاتێک',
  custom: 'دیاریکردنی ماوە',
}
type Period = keyof typeof periods
const pad = (n: number) => String(n).padStart(2, '0')

function localDay(d: Date) {
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
}

function daysAgo(day: string, n: number) {
  const d = new Date(day + 'T12:00')
  d.setDate(d.getDate() - n)
  return localDay(d)
}

function dateAndTime(iso: string) {
  const d = new Date(iso)
  return [localDay(d).split('-').reverse().join('/'), pad(d.getHours()) + ':' + pad(d.getMinutes())]
}

function usePeriod(initial: Period) {
  const [period, setPeriod] = useState<Period>(initial)
  const [today, setToday] = useState(() => localDay(new Date()))
  const [from, setFrom] = useState(() => daysAgo(today, 6))
  const [to, setTo] = useState(today)
  useEffect(() => {
    const timer = window.setInterval(() => setToday(localDay(new Date())), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const bounds = {
    today: [today, today],
    yesterday: [daysAgo(today, 1), daysAgo(today, 1)],
    week: [daysAgo(today, 6), today],
    month: [daysAgo(today, 29), today],
    all: ['', ''],
    custom: [from, to],
  }
  const [start, end] = bounds[period]
  const invalid = period === 'custom' && (!start || !end || start > end)
  function includes(iso: string) {
    if (period === 'all') return true
    const day = localDay(new Date(iso))
    return !invalid && day >= start && day <= end
  }

  const controls = (
    <>
      <select
        className="field"
        aria-label="ماوە"
        value={period}
        onChange={(e) => setPeriod(e.target.value as Period)}
      >
        {Object.entries(periods).map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
      {period === 'custom' && (
        <div className="hx-dates">
          <label>
            لە
            <input
              className="field"
              type="date"
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            تا
            <input
              className="field"
              type="date"
              value={to}
              min={from}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
        </div>
      )}
    </>
  )
  return { controls, invalid, includes, key: start + '/' + end }
}

function normalize(s: string) {
  return digits(s).toLowerCase().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/ـ/g, '').trim()
}

function units(sale: Sale) {
  return sale.items.reduce((sum, item) => sum + item.qty, 0)
}

function labelFor(row: Entry, ledger: boolean) {
  if (ledger) return row.refund ? 'گەڕاندنەوە' : 'فرۆشتن'
  return row.sale.returnedAt ? 'گەڕێنراوەتەوە' : 'تەواوبووە'
}

function exportCsv(rows: Entry[], ledger: boolean) {
  const header = [
    'ژمارەی پسووڵە',
    'کاشێر',
    'بەروار',
    'کات',
    ledger ? 'جۆر' : 'دۆخ',
    'پارەدان',
    'ژمارەی دانە',
    'پێش داشکاندن',
    'داشکاندن',
    'کۆی گشتی (د.ع)',
    'کاتی گەڕاندنەوە',
    'کاڵاکان',
  ]
  const fields = rows.map((row) => {
    const { sale, refund } = row
    const factor = refund ? -1 : 1
    return [
      sale.id,
      (sale.settings?.cashier ?? '').replace(/^([=+@-])/, "'$1"),
      ...dateAndTime(row.time),
      labelFor(row, ledger),
      methodNames[sale.method],
      units(sale) * factor,
      sale.subtotal * factor,
      sale.discount * factor,
      sale.total * factor,
      sale.returnedAt ? dateAndTime(sale.returnedAt).join(' ') : '',
      sale.items.map((item) => item.qty + ' × ' + item.name).join('، '),
    ]
  })
  const data = [header, ...fields]
    .map((row) => row.map((field) => '"' + String(field).replaceAll('"', '""') + '"').join(','))
    .join('\r\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(['\uFEFF' + data], { type: 'text/csv;charset=utf-8' }))
  link.download = (ledger ? 'report-' : 'receipts-') + localDay(new Date()) + '.csv'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function DownloadButton({ rows, ledger = false }: { rows: Entry[]; ledger?: boolean }) {
  return (
    <button type="button" className="btn" disabled={!rows.length} onClick={() => exportCsv(rows, ledger)}>
      <Download size={17} /> داگرتنی CSV
    </button>
  )
}

function Empty({ ledger, invalid, first }: { ledger: boolean; invalid: boolean; first: boolean }) {
  const Icon = ledger ? ChartNoAxesCombined : ReceiptText
  const title = invalid
    ? 'ماوەکە دروست نییە'
    : first
      ? 'هێشتا هیچ فرۆشتنێک تۆمار نەکراوە'
      : ledger
        ? 'لەم ماوەیەدا هیچ مامەڵەیەک نییە'
        : 'هیچ پسووڵەیەک نەدۆزرایەوە'
  const description = invalid
    ? 'بەرواری سەرەتا و کۆتایی بە ڕیز هەڵبژێرە.'
    : first
      ? 'دوای یەکەم فرۆشتن، وردەکارییەکان لێرە دەردەکەون.'
      : ledger
        ? 'ماوەیەکی تر هەڵبژێرە.'
        : 'وشەی گەڕان یان فلتەرەکان بگۆڕە.'
  return (
    <div className="hx-empty" role="status">
      <span>
        <Icon size={30} />
      </span>
      <strong>{title}</strong>
      <p>{description}</p>
    </div>
  )
}

function Entries({
  rows,
  openReceipt,
  ledger = false,
}: {
  rows: Entry[]
  openReceipt: Props['openReceipt']
  ledger?: boolean
}) {
  const [page, setPage] = useState(0)
  const perPage = 15
  const pageCount = Math.ceil(rows.length / perPage)
  const visiblePage = Math.min(page, pageCount - 1)
  const start = visiblePage * perPage
  return (
    <>
      <table className="hx-table">
        <thead>
          <tr>
            <th>پسووڵە</th>
            <th>بەروار و کات</th>
            <th>دانە</th>
            <th>پارەدان</th>
            <th>{ledger ? 'جۆر' : 'دۆخ'}</th>
            <th>کۆی گشتی</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.slice(start, start + perPage).map((row) => {
            const { sale, time, refund } = row
            const Method = sale.method === 'cash' ? Banknote : CreditCard
            const [date, clock] = dateAndTime(time)
            const returned = ledger ? refund : !!sale.returnedAt
            return (
              <tr key={sale.id + (refund ? '-return' : '')} onClick={() => openReceipt(sale)}>
                <td>
                  <button
                    type="button"
                    dir="ltr"
                    className="hx-receipt"
                    aria-label={'کردنەوەی پسووڵەی ' + sale.id}
                  >
                    {receiptNo(sale.id)}
                  </button>
                  {sale.settings?.cashier && <span className="receipt-by">{sale.settings.cashier}</span>}
                </td>
                <td>
                  <time dateTime={time} dir="ltr">
                    {date} <span>{clock}</span>
                  </time>
                </td>
                <td>{formatCount(units(sale))}</td>
                <td>
                  <span className="hx-method">
                    <Method size={17} />
                    {methodNames[sale.method]}
                  </span>
                </td>
                <td>
                  <span className={'hx-badge' + (returned ? ' hx-return' : '')}>{labelFor(row, ledger)}</span>
                </td>
                <td className={refund ? 'hx-negative' : ''}>
                  <Money value={refund && sale.total ? -sale.total : sale.total} />
                </td>
                <td>
                  <ChevronLeft size={18} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {pageCount > 1 && (
        <div className="hx-paging">
          <span>
            {formatCount(start + 1)} تا {formatCount(Math.min(start + perPage, rows.length))} لە{' '}
            {formatCount(rows.length)}
          </span>
          <div>
            <button
              type="button"
              className="icon-btn"
              aria-label="پەڕەی پێشوو"
              disabled={!visiblePage}
              onClick={() => setPage(visiblePage - 1)}
            >
              <ChevronRight size={18} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="پەڕەی دواتر"
              disabled={visiblePage + 1 >= pageCount}
              onClick={() => setPage(visiblePage + 1)}
            >
              <ChevronLeft size={18} />
            </button>
          </div>
        </div>
      )}
    </>
  )
}

export function History({ sales, openReceipt, manager }: Props & { manager: boolean }) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const period = usePeriod('all')
  const search = normalize(query).replace(/^#/, '')
  const rows = sales
    .filter((sale) => {
      if (!period.includes(sale.createdAt)) return false
      if (status !== 'all' && !!sale.returnedAt !== (status === 'returned')) return false
      return (
        !search ||
        receiptNo(sale.id).includes(search) ||
        normalize(sale.settings?.cashier ?? '').includes(search) ||
        sale.items.some(
          (item) => normalize(item.name).includes(search) || normalize(item.barcode).includes(search),
        )
      )
    })
    .map((sale) => ({ sale, time: sale.createdAt, refund: false }))

  return (
    <main className="page hx">
      <div className="page-heading">
        <h1>{manager ? 'پسووڵەکان' : 'پسووڵەکانی من'}</h1>
        {manager && <DownloadButton rows={rows} />}
      </div>
      <section className="panel hx-entries">
        <div className="hx-filters">
          <div className="hx-search">
            <Search size={19} />
            <input
              className="field"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ژمارەی پسووڵە، کاشێر، کاڵا یان بارکۆد"
              aria-label="گەڕان بەدوای پسووڵەدا"
            />
            {query && (
              <button type="button" aria-label="سڕینەوەی گەڕان" onClick={() => setQuery('')}>
                <X size={16} />
              </button>
            )}
          </div>
          <select
            className="field"
            aria-label="دۆخی پسووڵە"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="all">هەموو دۆخەکان</option>
            <option value="complete">تەواوبووە</option>
            <option value="returned">گەڕێنراوەتەوە</option>
          </select>
          {period.controls}
        </div>
        {rows.length ? (
          <Entries rows={rows} openReceipt={openReceipt} key={period.key + status + search} />
        ) : (
          <Empty ledger={false} first={!sales.length} invalid={period.invalid} />
        )}
      </section>
    </main>
  )
}

function summarize(rows: Entry[]) {
  let gross = 0,
    refunds = 0,
    count = 0
  const balance = { cash: 0, card: 0 }
  const items = new Map<string, { name: string; qty: number }>()
  for (const { sale, refund } of rows) {
    if (refund) refunds += sale.total
    else {
      count++
      gross += sale.total
    }
    const sign = refund ? -1 : 1
    balance[sale.method] += sign * sale.total
    for (const item of sale.items) {
      const qty = (items.get(item.id)?.qty ?? 0) + sign * item.qty
      items.set(item.id, { name: item.name, qty })
    }
  }
  const top = [...items.values()]
    .filter((item) => item.qty > 0)
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 5)
  return { gross, refunds, count, balance, top }
}

export function Reports({ sales, openReceipt }: Props) {
  const period = usePeriod('week')
  // Sales and refunds affect the till on their respective transaction dates.
  const rows: Entry[] = []
  for (const sale of sales) {
    if (period.includes(sale.createdAt)) rows.push({ sale, time: sale.createdAt, refund: false })
    if (sale.returnedAt && period.includes(sale.returnedAt))
      rows.push({ sale, time: sale.returnedAt, refund: true })
  }
  rows.sort((a, b) => b.time.localeCompare(a.time))
  const { gross, refunds, count, balance, top } = summarize(rows)
  const metrics = [
    { name: 'فرۆشتنی سافی', value: <Money value={gross - refunds} />, Icon: Wallet },
    { name: 'کۆی فرۆشتن', value: <Money value={gross} />, Icon: ChartNoAxesCombined },
    { name: 'پارەی گەڕاوە', value: <Money value={refunds} />, Icon: Undo2 },
    { name: 'ژمارەی پسووڵەکان', value: formatCount(count), Icon: ReceiptText },
  ]
  return (
    <main className="page hx">
      <div className="page-heading">
        <h1>ڕاپۆرتی فرۆشتن</h1>
        <div className="hx-tools">
          {period.controls}
          <DownloadButton rows={rows} ledger />
        </div>
      </div>
      {!period.invalid && (
        <div className="hx-metrics">
          {metrics.map(({ name, value, Icon }) => (
            <div key={name} className="panel hx-metric">
              <span>
                <Icon size={19} />
                {name}
              </span>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
      )}
      {!rows.length ? (
        <div className="panel">
          <Empty ledger first={!sales.length} invalid={period.invalid} />
        </div>
      ) : (
        <>
          <div className="hx-panels">
            <section className="panel">
              <h2>
                <ShoppingBasket size={20} />
                کاڵا پڕفرۆشەکان
              </h2>
              {!top.length && <p>دوای گەڕاندنەوە، هیچ کاڵایەکی فرۆشراو نەماوە.</p>}
              {top.map((item, i) => (
                <div key={i} className="hx-bar">
                  <span title={item.name}>{item.name}</span>
                  <div>
                    <div style={{ width: (100 * item.qty) / top[0].qty + '%' }} />
                  </div>
                  <b>{formatCount(item.qty)} دانە</b>
                </div>
              ))}
            </section>
            <section className="panel">
              <h2>
                <Wallet size={20} />
                پارەی سافی بەپێی شێوازی پارەدان
              </h2>
              <div className="hx-pay">
                <Banknote size={21} />
                {methodNames.cash}
                <strong>
                  <Money value={balance.cash} />
                </strong>
              </div>
              <div className="hx-pay">
                <CreditCard size={21} />
                {methodNames.card}
                <strong>
                  <Money value={balance.card} />
                </strong>
              </div>
              <p>پارەی گەڕاوە لە ڕۆژی گەڕاندنەوەکەدا لە کۆی فرۆشتن کەم دەکرێتەوە.</p>
            </section>
          </div>
          <section className="panel hx-entries">
            <h2>مامەڵەکان</h2>
            <Entries rows={rows} openReceipt={openReceipt} ledger key={period.key} />
          </section>
        </>
      )}
    </main>
  )
}
