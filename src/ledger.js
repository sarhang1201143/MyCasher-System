const valid = (x) => {
  if (!x) throw Error('تکایە بڕ و زانیارییەکان بپشکنەوە.')
}
export function balance(rows, id) {
  return rows.filter((r) => r.party === id).reduce((n, r) => n + r.amount, 0)
}
export function post(rows, body, products, sales, restore = false) {
  let { kind, name, party, amount, id, date, note, product, qty, cost, bill } =
    body
  valid(typeof id === 'string' && /^[a-f0-9-]{32,36}$/.test(id))
  if (rows.some((r) => r.id === id)) {
    valid(!restore)
    return
  }
  date = restore ? date : new Date().toISOString()
  valid(typeof date === 'string' && new Date(date).toISOString() === date)
  valid(typeof note === 'string' && note.length <= 250)
  const r = { kind, date, id, note, amount: 0 }
  const positive = (n) => Number.isSafeInteger(n) && n > 0 && n <= 1e12
  if (['customer', 'supplier', 'expense'].includes(kind)) {
    valid(typeof name === 'string' && name.trim() && name.length <= 100)
    r.name = name.trim()
    if (kind === 'expense') {
      valid(positive(amount))
      r.amount = amount
    }
  } else if (kind === 'cost' || kind === 'purchase') {
    const item = products.find((p) => p.id === product)
    valid(
      (item || restore) &&
        typeof product === 'string' &&
        positive(cost) &&
        cost <= 1e9,
    )
    r.cost = cost
    r.product = product
    r.name = restore ? name : item.name
    valid(typeof r.name === 'string')
    if (kind === 'purchase') {
      valid(
        rows.some((x) => x.id === party && x.kind === 'supplier') &&
          positive(qty) &&
          positive(cost * qty),
      )
      if (!restore) {
        valid(item.stock + qty <= 1e6)
        item.stock += qty
      }
      r.qty = qty
      r.party = party
      r.amount = qty * cost
    }
  } else {
    const contact = rows.find(
      (x) => x.id === party && ['customer', 'supplier'].includes(x.kind),
    )
    valid(contact && positive(amount) && ['debt', 'payment'].includes(kind))
    r.party = party
    r.amount = kind === 'payment' ? -amount : amount
    if (kind === 'payment') valid(balance(rows, party) >= amount)
    if (bill) {
      const sale = sales.find((s) => s.id === bill)
      valid(
        kind === 'debt' &&
          contact.kind === 'customer' &&
          sale &&
          !sale.returnedAt &&
          sale.total >= amount &&
          !rows.some((x) => x.bill === bill),
      )
      r.bill = bill
    }
  }
  rows.unshift(r)
}
