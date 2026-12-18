import { post } from '../src/ledger.js'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { check, text } from './validation.mjs'
import { createAccounts } from './accounts.mjs'

export { ApiError } from './validation.mjs'

function integer(value, min = 0, max = Number.MAX_SAFE_INTEGER) {
  check(
    Number.isSafeInteger(value) && value >= min && value <= max,
    'تکایە ژمارەیەکی تەواو و دروست بنووسە.',
  )
  return value
}

function slug(value) {
  check(typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value))
  return value
}

const maxStock = 1_000_000
const maxPrice = 1_000_000_000
const missingProduct = 'ئەم کاڵایە بەردەست نییە.'
const stockConflict = 'بڕی کاڵا گۆڕاوە. تکایە پەڕەکە نوێ بکەرەوە.'

export function openRegister(dbPath, seed = []) {
  if (dbPath !== ':memory:')
    mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(dbPath)
  const query = (sql) => db.prepare(sql)
  function readSettings(account) {
    const settings = query(
      'SELECT store, cashier, phone, footer FROM settings',
    ).get()
    if (account) settings.cashier = account.name
    return settings
  }

  // Reads use a consistent snapshot. Writers reserve their turn before checking current stock and balances.
  function transaction(update, write = true) {
    db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN')
    try {
      const result = update()
      db.exec('COMMIT')
      return result
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }

  function productImage(value) {
    const error =
      'وێنەکە دەبێت JPG، PNG یان WebP بێت و قەبارەکەی لە ٥١٢ کیلۆبایت زیاتر نەبێت.'
    check(typeof value === 'string', error)
    if (value.startsWith('/products/upload-')) {
      check(query('SELECT 1 FROM images WHERE path=?').get(value), error)
      return value
    }
    if (value === '' || /^\/products\/[\w-]+\.webp$/.test(value)) return value
    const match =
      /^data:image\/(jpeg|png|webp);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(value)
    check(match, error)
    const [, type, base64] = match
    const bytes = Buffer.from(base64, 'base64')
    check(
      bytes.length <= 512 * 1024 && bytes.toString('base64') === base64,
      error,
    )
    const valid = {
      png: bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
      jpeg: bytes.subarray(0, 3).toString('hex') === 'ffd8ff',
      webp:
        bytes.toString('ascii', 0, 4) === 'RIFF' &&
        bytes.toString('ascii', 8, 12) === 'WEBP',
    }
    check(valid[type], error)
    // Receipts reference immutable content, even after a product photo changes.
    const path =
      '/products/upload-' +
      createHash('sha256').update(bytes).digest('hex') +
      '.' +
      type
    query('INSERT OR IGNORE INTO images VALUES (?,?,?)').run(
      path,
      'image/' + type,
      bytes,
    )
    return path
  }

  function saveProduct(body, id, isNew, expectedStock) {
    const data = {
      id: slug(id),
      name: text(body.name, 100),
      barcode: text(body.barcode ?? '', 64, true),
      category: text(body.category, 40),
      price: integer(body.price, 1, maxPrice),
      stock: integer(body.stock, 0, maxStock),
      image: productImage(body.image ?? ''),
    }
    if (data.barcode) {
      const duplicate = query(
        'SELECT id FROM products WHERE barcode=? AND archived=0 AND id!=?',
      ).get(data.barcode, id)
      check(!duplicate, 'ئەم بارکۆدە بۆ کاڵایەکی تر بەکارهاتووە.', 409)
    }
    if (isNew) {
      query(`INSERT INTO products (id, name, barcode, category, price, stock, image)
        VALUES ($id, $name, $barcode, $category, $price, $stock, $image)`).run(
        data,
      )
    } else {
      checkStock(id, expectedStock)
      query(`UPDATE products SET name=$name, barcode=$barcode, category=$category,
        price=$price, stock=$stock, image=$image WHERE id=$id`).run(data)
    }
  }

  function checkStock(id, expectedStock) {
    const row = query(
      'SELECT stock FROM products WHERE id=? AND archived=0',
    ).get(id)
    check(row, missingProduct, 404)
    if (expectedStock !== undefined)
      check(row.stock === expectedStock, stockConflict, 409)
  }

  let accounts
  try {
    db.exec(
      'PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL',
    )
    transaction(() => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS images (
          path TEXT PRIMARY KEY, mime TEXT NOT NULL, bytes BLOB NOT NULL
        ) STRICT;
        CREATE TABLE IF NOT EXISTS products (
          id TEXT PRIMARY KEY, name TEXT NOT NULL, barcode TEXT NOT NULL, category TEXT NOT NULL,
          price INTEGER NOT NULL CHECK(price>0), stock INTEGER NOT NULL CHECK(stock>=0),
          image TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0
        ) STRICT;
        CREATE UNIQUE INDEX IF NOT EXISTS unique_barcode ON products(barcode)
          WHERE archived=0 AND barcode!='';
        CREATE TABLE IF NOT EXISTS sales (
          id INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE, createdAt TEXT NOT NULL, returnedAt TEXT,
          items TEXT NOT NULL CHECK(json_valid(items)),
          subtotal INTEGER NOT NULL, discount INTEGER NOT NULL, total INTEGER NOT NULL,
          method TEXT NOT NULL, paid INTEGER NOT NULL, change INTEGER NOT NULL
        ) STRICT;
        CREATE TABLE IF NOT EXISTS settings (
          id INTEGER PRIMARY KEY CHECK(id=1), store TEXT NOT NULL, cashier TEXT NOT NULL,
          phone TEXT NOT NULL, footer TEXT NOT NULL
        ) STRICT;
      `)
      // A restored older database has no reliable shop details for historical receipts.
      if (
        !query(
          "SELECT 1 FROM pragma_table_info('sales') WHERE name='settings'",
        ).get()
      ) {
        db.exec(
          'ALTER TABLE sales ADD COLUMN settings TEXT CHECK(settings IS NULL OR json_valid(settings))',
        )
      }
      db.exec(
        'CREATE TABLE IF NOT EXISTS journal(id INTEGER PRIMARY KEY, data TEXT NOT NULL)',
      )
      accounts = createAccounts(db, transaction)
      if (
        !query(
          "SELECT 1 FROM pragma_table_info('sales') WHERE name='cashierId'",
        ).get()
      ) {
        db.exec(
          'ALTER TABLE sales ADD COLUMN cashierId TEXT REFERENCES accounts(id)',
        )
      }
      db.exec('CREATE INDEX IF NOT EXISTS sales_cashier ON sales(cashierId)')
      if (!query('SELECT id FROM settings').get()) {
        query('INSERT INTO settings VALUES (1, ?, ?, ?, ?)').run(
          'مارکێتی من',
          'ئارام',
          '',
          'سوپاس بۆ کڕینەکەتان',
        )
        for (const product of seed) saveProduct(product, product.id, true)
      }
    })
  } catch (err) {
    db.close()
    throw err
  }

  function checkout(body, account) {
    const cashierId = account?.id ?? null
    const token = slug(body.token)
    const { method, items } = body
    const discount = integer(body.discount)
    const paid = integer(body.paid)
    check(method === 'cash' || method === 'card')
    check(Array.isArray(items) && items.length >= 1 && items.length <= 1000)
    const idSet = new Set()
    const request = items.map((item) => {
      const id = slug(item?.id)
      check(!idSet.has(id))
      idSet.add(id)
      return {
        id,
        qty: integer(item.qty, 1, maxStock),
        price: integer(item.price, 1, maxPrice),
      }
    })

    // Retries must work even after the original sale used the last item or was returned.
    const existing = query(
      'SELECT items, discount, method, paid, cashierId FROM sales WHERE token=?',
    ).get(token)
    if (existing) {
      const original = JSON.parse(existing.items)
      const sameItems =
        request.length === original.length &&
        request.every(
          ({ id, qty, price }, i) =>
            id === original[i].id &&
            qty === original[i].qty &&
            price === original[i].price,
        )
      check(
        cashierId === existing.cashierId &&
          sameItems &&
          discount === existing.discount &&
          method === existing.method &&
          paid === existing.paid,
        'ئەم ژمارەی فرۆشتنە پێشتر بەکارهاتووە.',
        409,
      )
      return
    }

    const find = query('SELECT * FROM products WHERE id=? AND archived=0')
    const deduct = query('UPDATE products SET stock=stock-? WHERE id=?')
    let subtotal = 0
    const lines = request.map(({ id, qty, price }) => {
      const product = find.get(id)
      check(product, missingProduct, 409)
      check(
        product.price === price,
        'نرخی کاڵا گۆڕاوە. تکایە پەڕەکە نوێ بکەرەوە.',
        409,
      )
      check(product.stock >= qty, 'بڕی ئەم کاڵایە لە کۆگا بەس نییە.', 409)
      subtotal = integer(subtotal + qty * product.price)
      deduct.run(qty, id)
      return {
        id,
        name: product.name,
        price,
        image: product.image,
        qty,
        barcode: product.barcode,
      }
    })
    check(discount <= subtotal, 'داشکاندن نابێت لە کۆی گشتی زیاتر بێت.')
    const total = subtotal - discount
    check(
      method === 'cash' ? paid >= total : paid === total,
      'بڕی پارەی دراو دروست نییە.',
    )
    query(`INSERT INTO sales (token,createdAt,items,subtotal,discount,total,method,paid,change,settings,cashierId)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
      token,
      new Date().toISOString(),
      JSON.stringify(lines),
      subtotal,
      discount,
      total,
      method,
      paid,
      paid - total,
      JSON.stringify(readSettings(account)),
      cashierId,
    )
  }

  function archiveSamples(ids) {
    check(
      Array.isArray(ids) &&
        ids.length &&
        ids.length <= seed.length &&
        new Set(ids).size === ids.length,
    )
    const archive =
      query(`UPDATE products SET archived=1 WHERE archived=0 AND id=$id
      AND name=$name AND barcode=$barcode AND category=$category
      AND price=$price AND stock=$stock AND image=$image`)
    for (const id of ids) {
      check(slug(id).startsWith('sample-'))
      const original = seed.find((product) => product.id === id)
      check(
        original && archive.run(original).changes === 1,
        'کاڵا نموونەییەکان گۆڕاون. تکایە پەڕەکە نوێ بکەرەوە.',
        409,
      )
    }
  }

  function refund(id) {
    check(
      !ledger().some(
        (x) =>
          x.bill === id &&
          ledger()
            .filter((y) => y.party === x.party)
            .reduce((a, y) => a + y.amount, 0) > 0,
      ),
      'سەرەتا قەرزی کڕیار یەکلایی بکەرەوە.',
    )
    const sale = query('SELECT items, returnedAt FROM sales WHERE id=?').get(
      integer(id, 1),
    )
    check(sale, 'ئەم پسووڵەیە نەدۆزرایەوە.', 404)
    check(!sale.returnedAt, 'ئەم پسووڵەیە پێشتر گەڕێنراوەتەوە.', 409)
    const restock = query(
      'UPDATE products SET stock=stock+? WHERE id=? AND stock+?<=?',
    )
    for (const { id: productId, qty } of JSON.parse(sale.items)) {
      check(
        restock.run(qty, productId, qty, maxStock).changes === 1,
        'گەڕاندنەوە بڕی کاڵا لە سنووری ڕێگەپێدراو زیاتر دەکات.',
        409,
      )
    }
    query('UPDATE sales SET returnedAt=? WHERE id=?').run(
      new Date().toISOString(),
      id,
    )
  }

  const ledger = () =>
    JSON.parse(query('SELECT data FROM journal WHERE id=1').get()?.data || '[]')
  return {
    journal: (body) =>
      transaction(() => {
        const rows = ledger()
        const products = query(
          'SELECT id,name,stock FROM products WHERE archived=0',
        ).all()
        try {
          post(
            rows,
            body,
            products,
            query('SELECT id,total,returnedAt FROM sales').all(),
          )
        } catch {
          check(false)
        }
        if (body.kind === 'purchase') {
          const p = products.find((p) => p.id === body.product)
          if (p)
            query('UPDATE products SET stock=? WHERE id=?').run(p.stock, p.id)
        }
        query('INSERT OR REPLACE INTO journal VALUES(1,?)').run(
          JSON.stringify(rows),
        )
      }),
    accounts,
    state: (account) =>
      transaction(() => {
        const products =
          query(`SELECT id, name, barcode, category, price, stock, image FROM products
        WHERE archived=0 ORDER BY rowid`).all()
        const sales =
          account?.role === 'cashier'
            ? query(
                'SELECT * FROM sales WHERE cashierId=? ORDER BY id DESC',
              ).all(account.id)
            : query('SELECT * FROM sales ORDER BY id DESC').all()
        for (const sale of sales) {
          if (sale.cashierId === null) delete sale.cashierId
          sale.items = JSON.parse(sale.items)
          if (sale.settings === null) delete sale.settings
          else sale.settings = JSON.parse(sale.settings)
        }
        return {
          products,
          sales,
          settings: readSettings(account),
          ...(account?.role !== 'cashier' && ledger().length
            ? { ledger: ledger() }
            : {}),
        }
      }, false),
    createProduct: (body) =>
      transaction(() => saveProduct(body, randomUUID(), true)),
    updateProduct: (id, body, expectedStock) =>
      transaction(() => saveProduct(body, id, false, expectedStock)),
    deleteProduct: (id, expectedStock) =>
      transaction(() => {
        checkStock(id, expectedStock)
        query('UPDATE products SET archived=1 WHERE id=?').run(id)
      }),
    archiveSamples: ({ ids }) => transaction(() => archiveSamples(ids)),
    updateSettings({ store, cashier, phone, footer }, account) {
      query(
        'UPDATE settings SET store=?, cashier=?, phone=?, footer=? WHERE id=1',
      ).run(
        text(store, 80),
        text(account?.name ?? cashier, 80),
        text(phone, 40, true),
        text(footer, 200, true),
      )
    },
    checkout: (body, account) => transaction(() => checkout(body, account)),
    refund: (id) => transaction(() => refund(id)),
    image: (path) =>
      query('SELECT mime, bytes FROM images WHERE path=?').get(path),
    backup: (path) => query('VACUUM INTO ?').run(path),
    close: () => db.close(),
  }
}
