import { useState } from 'react'
import { Money, type State, type Mutate, AmountInput } from './shared'
import { balance } from './ledger'
const labels: Record<string, string> = {
  customer: 'کڕیاری نوێ',
  supplier: 'دابینکەری نوێ',
  purchase: 'کڕین بۆ کۆگا',
  cost: 'نرخی کڕینی دانە',
  debt: 'قەرزی نوێ',
  payment: 'دانەوەی قەرز',
  expense: 'خەرجی',
}
export function Books({ data, mutate }: { data: State; mutate: Mutate }) {
  const rows = data.ledger ?? []
  const [kind, set] = useState('customer'),
    [amount, A] = useState(''),
    [qty, Q] = useState('1'),
    [party, P] = useState(''),
    [filter, F] = useState(''),
    [busy, B] = useState(false),
    [error, E] = useState('')
  const parties = rows.filter((r) => ['supplier', 'customer'].includes(r.kind))
  const item = ['purchase', 'cost'].includes(kind),
    contact = ['supplier', 'customer'].includes(kind),
    needs = ['purchase', 'debt', 'payment'].includes(kind)
  let net = 0,
    missing = false
  for (const sale of data.sales.filter((s) => !s.returnedAt)) {
    net += sale.total
    for (const l of sale.items) {
      const c = rows.find(
        (x) => x.product === l.id && x.date <= sale.createdAt,
      )?.cost
      if (!c) missing = true
      else net -= c * l.qty
    }
  }
  const expenses = rows.reduce(
    (v, x) => (x.kind === 'expense' ? v + x.amount : v),
    0,
  )
  const total = (k: string) =>
    parties
      .filter((p) => p.kind === k)
      .reduce((n, p) => n + balance(rows, p.id), 0)
  return (
    <main className="page hx">
      <div className="page-heading">
        <h1>حیسابەکان</h1>هەموو کاتێک
      </div>
      <div className="hx-metrics">
        {['قەرزی کڕیاران', 'قەرزی دابینکەران', 'خەرجی', 'قازانجی سافی'].map(
          (label, i) => (
            <div className="panel hx-metric" key={i}>
              <span>{label}</span>
              <strong>
                {missing && i === 3 ? (
                  'نرخی کڕین نادیارە'
                ) : (
                  <Money
                    value={
                      [
                        total('customer'),
                        total('supplier'),
                        expenses,
                        net - expenses,
                      ][i]
                    }
                  />
                )}
              </strong>
            </div>
          ),
        )}
      </div>
      <div className="hx-panels">
        <section className="panel">
          <form
            className="form"
            onSubmit={async (e) => {
              e.preventDefault()
              const f = e.currentTarget
              const values = Object.fromEntries(new FormData(f))
              B(true)
              const result = await mutate('journal', {
                ...values,
                id: crypto.randomUUID(),
                kind,
                party,
                amount: Number(amount),
                cost: Number(amount),
                qty: Number(qty),
                bill: Number(values.bill || 0),
              })
              B(false)
              if (result) {
                f.reset()
                A('')
                Q('1')
                P('')
                E('تۆمار کرا')
              }
            }}
          >
            <label>
              جۆری مامەڵە
              <select
                className="field"
                value={kind}
                onChange={(e) => {
                  set(e.target.value)
                  A('')
                  P('')
                  E('')
                }}
              >
                {Object.entries(labels).map(([id, label]) => (
                  <option value={id} key={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {(contact || kind === 'expense') && (
              <label>
                ناو
                <input required className="field" name="name" maxLength={100} />
              </label>
            )}
            {needs && (
              <label>
                لایەنی حیساب
                <select
                  className="field"
                  required
                  value={party}
                  onChange={(e) => P(e.target.value)}
                >
                  <option value="">هەڵبژێرە</option>
                  {parties
                    .filter((x) => kind !== 'purchase' || x.kind === 'supplier')
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.kind === 'supplier' ? 'دابینکەر' : 'کڕیار'} ·{' '}
                        {x.name} · {balance(rows, x.id)}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {item && (
              <label>
                کاڵا
                <select className="field" name="product" required>
                  {data.products.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {kind === 'purchase' && (
              <label>
                ژمارەی دانە
                <AmountInput value={qty} setValue={Q} required />
              </label>
            )}
            {kind === 'debt' &&
              parties.find((p) => p.id === party)?.kind === 'customer' && (
                <label>
                  پسووڵە
                  <select
                    className="field"
                    name="bill"
                    onChange={(e) =>
                      A(
                        String(
                          data.sales.find(
                            (x) => x.id === Number(e.target.value),
                          )?.total ?? '',
                        ),
                      )
                    }
                  >
                    <option value="">بێ پسووڵە</option>
                    {data.sales
                      .filter(
                        (s) =>
                          !s.returnedAt && !rows.some((r) => r.bill === s.id),
                      )
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          #{s.id} · {s.total}
                        </option>
                      ))}
                  </select>
                </label>
              )}
            {!contact && (
              <label>
                {item ? 'تێچووی یەک دانە' : 'بڕی پارە'} (د.ع)
                <AmountInput value={amount} setValue={A} required />
              </label>
            )}
            {kind === 'purchase' && (
              <p>
                زیاد دەکرێت بۆ کۆگا و قەرزی دابینکەر ·{' '}
                <Money value={Number(qty) * Number(amount)} />
              </p>
            )}
            <label>
              {contact ? 'تەلەفۆن و تێبینی' : 'تێبینی'}
              <input className="field" name="note" maxLength={250} />
            </label>
            <button className="btn primary" disabled={busy}>
              تۆمارکردن
            </button>
            <span role="status">{error}</span>
          </form>
        </section>
        <section className="panel">
          <h2>تۆماری مامەڵەکان</h2>
          <select
            className="field"
            value={filter}
            onChange={(e) => F(e.target.value)}
          >
            <option value="">هەموو</option>
            {parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {balance(rows, p.id)}
              </option>
            ))}
          </select>
          {rows
            .filter((x) => !filter || x.id === filter || x.party === filter)
            .map((x) => (
              <div
                key={x.id}
                className="hx-pay"
                style={{ overflowWrap: 'anywhere' }}
              >
                <div>
                  {labels[x.kind]} ·{' '}
                  {parties.find((p) => p.id === x.party)?.name} {x.name}{' '}
                  {x.bill ? '#' + x.bill : ''} {x.qty ? '× ' + x.qty : ''}
                  <p>
                    {new Date(x.date).toLocaleDateString('en-GB')} {x.note}
                  </p>
                </div>
                <strong>
                  <Money value={x.amount || x.cost || balance(rows, x.id)} />
                </strong>
              </div>
            ))}
          <p>
            قازانج بە دوا نرخی کڕینی تۆمارکراو پێش فرۆشتن حیساب دەکرێت. بۆ
            پارەدانی دابینکەر «دانەوەی قەرز» هەڵبژێرە.
          </p>
        </section>
      </div>
    </main>
  )
}
