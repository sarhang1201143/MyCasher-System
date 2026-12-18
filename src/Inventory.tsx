import { useState, type FormEvent } from 'react'
import { Backup, ImportBackup } from './Backup'
import { Archive, Camera, Check, DatabaseBackup, PackageOpen, Pencil, Plus, Trash2, X } from 'lucide-react'
import {
  unchangedSamples,
  AmountInput,
  baseCategories,
  categories,
  Confirm,
  digits,
  matches,
  Modal,
  Money,
  number,
  Photo,
  SearchField,
  type Mutate,
  type Notify,
  type Product,
  type Settings,
} from './shared'

type Shared = { mutate: Mutate; notify: Notify }

export function Inventory({ products, mutate, notify }: Shared & { products: Product[] }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [editing, setEditing] = useState<Product | 'new'>()
  const [remove, setRemove] = useState<Product>()
  const [archive, setArchive] = useState(false)
  const samples = unchangedSamples(products)
  const groups = categories(products)
  const filtered = products.filter(
    (p) => matches(p, query) && (!groups.includes(filter) || p.category === filter),
  )
  return (
    <main className="page">
      <div className="page-heading">
        <h1>بەڕێوەبردنی کاڵاکان</h1>
        <button className="btn primary" onClick={() => setEditing('new')}>
          <Plus size={19} />
          کاڵای نوێ
        </button>
      </div>
      <section className="panel inventory">
        <div className="inventory-tools">
          <SearchField query={query} onQuery={setQuery} />
          <select
            className="field"
            aria-label="پۆلی کاڵا"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">هەموو پۆلەکان</option>
            {groups.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
        <div className="product-table">
          <div className="inv-row inv-head">
            <span>ناوی کاڵا</span>
            <span>پۆل</span>
            <span>بارکۆد</span>
            <span>نرخ</span>
            <span>لە کۆگادا</span>
          </div>
          {filtered.map((p) => (
            <div className="inv-row" key={p.id}>
              <div className="inv-info">
                <div className="thumb">
                  <Photo product={p} />
                </div>
                <span>{p.name}</span>
              </div>
              <span className="inv-category">{p.category}</span>
              <bdi className="inv-barcode">{p.barcode || '—'}</bdi>
              <Money value={p.price} />
              <span className={'inv-stock' + (p.stock <= 5 ? ' low' : '')}>
                {p.stock ? number(p.stock) + ' دانە' : 'تەواو بووە'}
              </span>
              <div className="inv-actions">
                <button
                  className="icon-btn"
                  aria-label={'دەستکاری ' + p.name}
                  title="دەستکاری"
                  onClick={() => setEditing(p)}
                >
                  <Pencil size={17} />
                </button>
                <button
                  className="icon-btn delete"
                  aria-label={'سڕینەوەی ' + p.name}
                  title="سڕینەوە"
                  onClick={() => setRemove(p)}
                >
                  <Trash2 size={18} />
                </button>
              </div>
            </div>
          ))}
        </div>
        {!filtered.length && (
          <div className="empty">
            <PackageOpen />
            <p>هیچ کاڵایەک نەدۆزرایەوە</p>
          </div>
        )}
      </section>
      {!!samples.length && (
        <button className="btn sample-action" onClick={() => setArchive(true)}>
          <Archive size={18} /> لابردنی کاڵا نموونەییەکان ({samples.length})
        </button>
      )}
      {archive && (
        <Confirm
          title="لابردنی کاڵا نموونەییەکان"
          action="لابردن"
          onClose={() => setArchive(false)}
          onConfirm={async () => {
            const ok = await mutate('archive-samples', { ids: samples.map((p) => p.id) })
            setArchive(false)
            if (ok) {
              setQuery('')
              setFilter('')
              notify('کاڵا نموونەییەکان لابران')
            }
          }}
        >
          دڵنیایت دەتەوێت {samples.length} کاڵای نموونەیی لاببەیت؟ کاڵا نوێکان و ئەوانەی دەستکاریت کردوون
          دەمێننەوە.
        </Confirm>
      )}
      {editing && (
        <ProductForm
          product={editing === 'new' ? undefined : editing}
          groups={groups}
          {...{ mutate, notify }}
          close={() => setEditing(undefined)}
          onSaved={() => {
            setQuery('')
            setFilter('')
            setEditing(undefined)
          }}
        />
      )}
      {remove && (
        <Confirm
          title="سڕینەوەی کاڵا"
          action="سڕینەوە"
          onClose={() => setRemove(undefined)}
          onConfirm={async () => {
            if (await mutate('products/' + remove.id, undefined, 'DELETE', remove.stock)) {
              notify('کاڵاکە سڕایەوە')
              setRemove(undefined)
            }
          }}
        >
          دڵنیایت دەتەوێت «{remove.name}» بسڕیتەوە؟ پسووڵەکانی پێشوو دەمێننەوە.
        </Confirm>
      )}
    </main>
  )
}

async function resize(file: File) {
  if (file.size > 12 * 1024 * 1024) throw Error()
  const pic = await createImageBitmap(file)
  const c = document.createElement('canvas')
  const scale = Math.min(1, 640 / Math.max(pic.width, pic.height))
  c.width = Math.max(1, Math.round(pic.width * scale))
  c.height = Math.max(1, Math.round(pic.height * scale))
  c.getContext('2d')!.drawImage(pic, 0, 0, c.width, c.height)
  pic.close()
  return c.toDataURL('image/webp', 0.86)
}

function ProductForm({
  product: p,
  groups,
  mutate,
  notify,
  close,
  onSaved,
}: Shared & {
  product?: Product
  groups: string[]
  close: () => void
  onSaved: () => void
}) {
  const [image, setImage] = useState(p?.image || '')
  const [price, setPrice] = useState(p ? String(p.price) : '')
  const [stock, setStock] = useState(p ? String(p.stock) : '')
  const [busy, setBusy] = useState(false)
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const get = (key: string) => String(data.get(key)).trim()
    if (!get('name') || !get('category') || !Number(price))
      return notify('ناو و پۆل و نرخی دروست بنووسە.', true)
    if (Number(price) > 1e9 || Number(stock) > 1e6)
      return notify('زۆرترین نرخ ١ ملیار دینار و زۆرترین بڕ ١ ملیۆن دانەیە.', true)
    setBusy(true)
    const ok = await mutate(
      'products' + (p ? '/' + p.id : ''),
      {
        name: get('name'),
        category: get('category'),
        barcode: digits(get('barcode')),
        price: Number(price),
        stock: Number(stock),
        image,
      },
      p ? 'PUT' : 'POST',
      p?.stock,
    )
    setBusy(false)
    if (ok) {
      notify(p ? 'گۆڕانکارییەکان پاشەکەوت کران' : 'کاڵاکە زیاد کرا')
      onSaved()
    }
  }
  return (
    <Modal title={p ? 'دەستکاری کاڵا' : 'زیادکردنی کاڵای نوێ'} onClose={() => !busy && close()} wide>
      <form className="modal-body form" onSubmit={save}>
        <div className="image-edit">
          <div className="thumb">
            <Photo product={{ image }} />
          </div>
          <label className="btn">
            <Camera size={18} />
            {image ? 'گۆڕینی وێنە' : 'زیادکردنی وێنە'}
            <input
              type="file"
              className="sr-only"
              accept="image/jpeg,image/png,image/webp"
              disabled={busy}
              onChange={async (e) => {
                const input = e.target,
                  file = input.files?.[0]
                if (!file) return
                setBusy(true)
                try {
                  setImage(await resize(file))
                } catch {
                  notify('وێنەکە ناکرێتەوە. وێنەیەکی تر تا ١٢ مێگابایت هەڵبژێرە.', true)
                } finally {
                  input.value = ''
                  setBusy(false)
                }
              }}
            />
          </label>
          {image && (
            <button
              className="icon-btn delete"
              type="button"
              title="سڕینەوەی وێنە"
              onClick={() => setImage('')}
            >
              <X size={18} />
            </button>
          )}
        </div>
        <label>
          ناوی کاڵا
          <input name="name" className="field" data-focus defaultValue={p?.name} maxLength={100} required />
        </label>
        <div className="paired">
          <label>
            پۆل
            <input
              name="category"
              className="field"
              list="categories"
              placeholder="هەڵبژێرە یان بنووسە"
              defaultValue={p?.category}
              maxLength={40}
              required
            />
            <datalist id="categories">
              {Array.from(new Set([...groups, ...baseCategories])).map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
          </label>
          <label>
            بارکۆد (ئارەزوومەندانە)
            <input className="field" name="barcode" dir="ltr" defaultValue={p?.barcode} maxLength={64} />
          </label>
        </div>
        <div className="paired">
          <label>
            نرخی فرۆشتن (د.ع)
            <AmountInput value={price} setValue={setPrice} required />
          </label>
          <label>
            بڕی کاڵا لە کۆگادا
            <AmountInput value={stock} setValue={setStock} required />
          </label>
        </div>
        <footer className="actions">
          <button className="btn primary" disabled={busy}>
            <Check size={19} />
            پاشەکەوتکردن
          </button>
          <button type="button" className="btn" onClick={close} disabled={busy}>
            پاشگەزبوونەوە
          </button>
        </footer>
      </form>
    </Modal>
  )
}

export function SettingsDialog({
  settings,
  close,
  mutate,
  notify,
}: Shared & { settings: Settings; close: () => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal title="ڕێکخستنەکان" onClose={() => !busy && close()}>
      <form
        className="modal-body form"
        onSubmit={async (e) => {
          e.preventDefault()
          const next = Object.fromEntries(new FormData(e.currentTarget))
          setBusy(true)
          const ok = await mutate('settings', next, 'PUT')
          setBusy(false)
          if (ok) {
            notify('ڕێکخستنەکان پاشەکەوت کران')
            close()
          }
        }}
      >
        <label>
          ناوی فرۆشگا
          <input className="field" name="store" required maxLength={80} defaultValue={settings.store} />
        </label>
        <label>
          ژمارەی تەلەفۆن
          <input
            className="field"
            name="phone"
            dir="ltr"
            type="tel"
            maxLength={40}
            defaultValue={settings.phone}
          />
        </label>
        <label>
          پەیامی کۆتایی پسووڵە
          <input className="field" name="footer" maxLength={200} defaultValue={settings.footer} />
        </label>
        <Backup className="btn backup" notify={notify}>
          <DatabaseBackup size={19} />
          داگرتنی پاشەکەوتی داتاکان
        </Backup>
        {import.meta.env.MODE === 'offline' && <ImportBackup {...{ mutate, notify }} />}
        <footer className="actions">
          <button className="btn primary" disabled={busy}>
            <Check size={19} />
            پاشەکەوتکردن
          </button>
          <button type="button" className="btn" onClick={close} disabled={busy}>
            داخستن
          </button>
        </footer>
      </form>
    </Modal>
  )
}
