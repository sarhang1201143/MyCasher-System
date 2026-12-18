import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { ApiError, openRegister } from '../server/register.mjs'

const milk = {
  id: 'milk',
  name: 'شیر',
  barcode: '0099',
  category: 'خواردن',
  price: 1500,
  stock: 4,
  image: '',
}
const bread = {
  id: 'bread',
  name: 'نان',
  barcode: '0598',
  category: 'خواردن',
  price: 250,
  stock: 8,
  image: '',
}
const cart = {
  token: 'purchase_1',
  method: 'cash',
  paid: 5000,
  discount: 500,
  items: [
    { id: milk.id, qty: 2, price: milk.price },
    { id: bread.id, qty: 4, price: bread.price },
  ],
}

function fixture(t) {
  const register = openRegister(':memory:', [milk, bread])
  t.after(register.close)
  return register
}

test('sale totals use inventory prices and a replay cannot charge or deduct twice', (t) => {
  const register = fixture(t)
  register.checkout(cart)
  const after = register.state()
  assert.deepEqual(
    after.products.map((p) => p.stock),
    [2, 4],
  )
  const [sale] = after.sales
  assert.equal(sale.id, 1)
  assert.equal(sale.subtotal, 4000)
  assert.equal(sale.total, 3500)
  assert.equal(sale.change, 1500)
  assert.equal(sale.returnedAt, null)
  register.checkout(cart)
  assert.throws(() => register.checkout({ ...cart, paid: 6000 }), { status: 409 })
  assert.deepEqual(register.state(), after)
  register.checkout({ ...cart, token: 'purchase_2', method: 'card', paid: sale.total })
  assert.deepEqual(
    register.state().sales.map((s) => s.id),
    [2, 1],
  )
  assert.deepEqual(
    register.state().products.map((p) => p.stock),
    [0, 0],
  )
  assert.throws(() => register.checkout({ ...cart, token: 'purchase_3' }), { status: 409 })
})

test('a bad line, changed price, or bad payment rolls back all stock changes', (t) => {
  const register = fixture(t)
  const before = register.state()
  const [first, second] = cart.items
  for (const invalid of [
    { method: 'card' },
    { method: 'unknown' },
    { paid: 3499 },
    { paid: -1 },
    { paid: 4500.5 },
    { discount: -1 },
    { discount: 4001 },
    { token: '' },
    { items: [] },
    { items: [first, first] },
    { items: [first, null] },
    { items: [first, { ...second, qty: 9 }] },
    { items: [first, { ...second, id: 'unknown' }] },
    { items: [first, { ...second, qty: -1 }] },
    { items: [first, { ...second, price: 1 }] },
    { items: [first, { ...second, qty: 1.5 }] },
  ]) {
    assert.throws(() => register.checkout({ ...cart, ...invalid }), ApiError)
    assert.deepEqual(register.state(), before)
  }
})

test('edits respect current quantities, preserve original receipts, and allow one full refund', (t) => {
  const register = fixture(t)
  register.checkout(cart)
  const rename = { ...milk, name: 'شیری تازە', price: 2000, stock: 6 }
  assert.throws(() => register.updateProduct(milk.id, rename, 4), { status: 409 })
  register.updateProduct(milk.id, rename, 2)
  const snapshot = register.state().sales[0].items[0]
  assert.equal(snapshot.price, milk.price)
  assert.equal(snapshot.name, milk.name)
  register.refund(1)
  const after = register.state()
  assert.ok(Date.parse(after.sales[0].returnedAt))
  assert.deepEqual(
    after.products.map((p) => p.stock),
    [8, 8],
  )
  assert.throws(() => register.refund(1), { status: 409 })
  register.checkout(cart)
  assert.deepEqual(register.state(), after)
})

test('deleting a sold product releases its barcode and refunds cannot restock a replacement', (t) => {
  const register = fixture(t)
  register.checkout(cart)
  assert.throws(() => register.createProduct(milk), { status: 409 })
  register.deleteProduct(milk.id)
  register.createProduct(milk)
  register.refund(1)
  const { products } = register.state()
  assert.equal(products.length, 2)
  const replacement = products.find((p) => p.barcode === milk.barcode)
  assert.notEqual(replacement.id, milk.id)
  assert.equal(replacement.stock, milk.stock)
  register.createProduct({ ...bread, barcode: '' })
  register.createProduct({ ...milk, barcode: '' })
  assert.equal(register.state().products.length, 4)
})

test('settings validate before saving and uploaded photos survive edits as immutable references', (t) => {
  const register = fixture(t)
  const original = register.state().settings
  assert.throws(() => register.updateSettings({ ...original, store: ' ' }), ApiError)
  assert.deepEqual(register.state().settings, original)
  register.updateSettings({ ...original, store: '  مارکێت  ' })
  assert.equal(register.state().settings.store, 'مارکێت')
  const base64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMB/axc3p8AAAAASUVORK5CYII='
  register.updateProduct(milk.id, { ...milk, image: 'data:image/png;base64,' + base64 })
  const saved = register.state().products[0]
  assert.match(saved.image, /^\/products\/upload-[a-f0-9]+\.png$/)
  register.updateProduct(milk.id, saved)
  register.checkout(cart)
  register.updateProduct(milk.id, { ...milk, stock: 2 })
  const { image } = register.state().sales[0].items[0]
  assert.equal(image, saved.image)
  assert.equal(Buffer.from(register.image(image).bytes).toString('base64'), base64)
})

test('receipt settings stay fixed after edits, retries and refunds', (t) => {
  const register = fixture(t)
  const initial = { ...register.state().settings }
  const changed = { store: 'بازاڕ', cashier: 'هێمن', phone: '001122', footer: 'سوپاس' }
  register.checkout({ ...cart, settings: changed })
  register.updateSettings(changed)
  register.checkout(cart)
  register.refund(1)
  register.checkout({ ...cart, token: 'purchase_2' })
  assert.deepEqual(
    register.state().sales.map((sale) => sale.settings),
    [changed, initial],
  )
})

test('opening an older backup preserves receipts without inventing past settings', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cashier-migration-'))
  const path = join(dir, 'legacy.sqlite')
  const original = fixture(t)
  original.checkout(cart)
  original.backup(path)
  const db = new DatabaseSync(path)
  db.exec(`ALTER TABLE sales DROP COLUMN settings;
    DROP INDEX sales_cashier;
    ALTER TABLE sales DROP COLUMN cashierId;
    DROP TABLE accounts`)
  db.close()
  const restored = openRegister(path, [milk, bread])
  t.after(() => {
    restored.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const before = original.state()
  delete before.sales[0].settings
  assert.deepEqual(restored.state(), before)
  assert.equal(restored.accounts.setup(), true)
  assert.equal(restored.state({ role: 'manager', name: 'manager' }).sales.length, 1)
  assert.deepEqual(restored.state({ role: 'cashier', name: 'staff', id: 'staff' }).sales, [])
  restored.checkout({ ...cart, token: 'new-sale' })
  assert.deepEqual(restored.state().sales[0].settings, { ...before.settings })
})

test('sample removal matches the entire original row and rolls back every stale batch', (t) => {
  const first = { ...milk, id: 'sample-1' }
  const second = { ...bread, id: 'sample-2' }
  const register = openRegister(':memory:', [first, second, { ...bread, barcode: '0011' }])
  t.after(register.close)
  const ids = [first.id, second.id]
  for (const edit of [
    { name: 'نانێکی تر' },
    { barcode: '0599' },
    { category: 'نان' },
    { price: 500 },
    { stock: 7 },
    { image: '/products/other.webp' },
  ]) {
    register.updateProduct(second.id, { ...second, ...edit })
    const before = register.state()
    assert.throws(() => register.archiveSamples({ ids }), { status: 409 })
    assert.deepEqual(register.state(), before)
  }
  register.updateProduct(second.id, second)
  for (const invalid of [[], ['bread'], ['sample-missing'], [first.id, first.id], [null]]) {
    assert.throws(() => register.archiveSamples({ ids: invalid }), ApiError)
  }
  register.archiveSamples({ ids })
  assert.deepEqual(
    register.state().products.map((p) => p.id),
    ['bread'],
  )
  assert.throws(() => register.archiveSamples({ ids }), { status: 409 })
})
