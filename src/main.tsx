import { Books } from './Books'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import {
  DatabaseBackup,
  UsersRound,
  KeyRound,
  LogOut,
  UserPen,
  ChartNoAxesColumn,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Expand,
  Minimize,
  Package,
  ReceiptText,
  Settings2,
  ShoppingBag,
  X,
} from 'lucide-react'
import { Welcome, Accounts, AccountForm, roles } from './Access'
import {
  session,
  expectedUser,
  connectionError,
  standalone,
  message,
  signedOut,
} from './session'
import {
  type Session,
  type Account,
  type Sale,
  type Mutate,
  type Notify,
  type State,
} from './shared'
import { Backup } from './Backup'
import { readOffline, changeOffline } from './offline'
import { History, Reports } from './History'
import { Inventory, SettingsDialog } from './Inventory'
import { Register } from './Register'
import { Receipt } from './Payment'
import '@fontsource-variable/vazirmatn'
import './styles.css'
import './access.css'

const nav = [
  { label: 'فرۆشتن', icon: ShoppingBag },
  { label: 'کاڵاکان', icon: Package },
  { label: 'پسووڵەکان', icon: ReceiptText },
  { label: 'حیسابەکان', icon: ChartNoAxesColumn },
  { label: 'هەژمارەکان', icon: UsersRound },
]

function Header({
  page,
  go,
  settings,
  user,
  logout,
  password,
  openSettings,
  notify,
}: {
  page: number
  go: (n: number) => void
  settings: State['settings']
  user: Account
  logout: () => void
  password: () => void
  openSettings: () => void
  notify: Notify
}) {
  const manager = user.role === 'manager'
  const [expanded, setExpanded] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function outside(e: Event) {
      if (!menu.current?.contains(e.target as Node)) setExpanded(false)
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setExpanded(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [])
  const [full, setFull] = useState(!!document.fullscreenElement)
  useEffect(() => {
    function change() {
      setFull(!!document.fullscreenElement)
    }
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])
  async function toggle() {
    try {
      if (full) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      notify('پڕکردنەوەی شاشە لەم وێبگەڕەدا بەردەست نییە.', true)
    }
  }
  return (
    <header className="topbar">
      <div className="topbar-in">
        <button className="brand" onClick={() => go(0)}>
          <img src="/logo.svg" alt="" width={39} height={41} />
          کاشێر
        </button>
        <nav className={manager ? 'manager-nav' : 'cashier-nav'}>
          {nav.map(
            ({ label, icon: Icon }, i) =>
              (manager || i === 0 || i === 2) && (
                <button
                  key={i}
                  aria-current={i === page ? 'page' : undefined}
                  onClick={() => go(i)}
                >
                  <Icon size={21} />
                  {label}
                </button>
              ),
          )}
        </nav>
        <div className="toolbar">
          {document.fullscreenEnabled && (
            <button
              className="icon-btn full"
              onClick={toggle}
              title={full ? 'گەڕانەوە' : 'پڕکردنەوەی شاشە'}
            >
              {full ? <Minimize /> : <Expand />}
            </button>
          )}
          {manager && (
            <button
              className="icon-btn"
              title="ڕێکخستنەکان"
              onClick={openSettings}
            >
              <Settings2 size={21} />
            </button>
          )}
          <div className="user-menu" ref={menu}>
            <button
              className="profile"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
              title="زانیارییەکانی کاشێر"
            >
              <span className="avatar">{user.name.slice(0, 1)}</span>
              <span className="profile-info">
                <strong>{user.name}</strong>
                <small>{roles[user.role]}</small>
              </span>
              <ChevronDown size={16} />
            </button>
            {expanded && (
              <div className="profile-popup panel">
                <strong>{settings.store}</strong>
                <span>
                  {user.name} · {roles[user.role]}
                </span>
                {manager && (
                  <>
                    <button
                      onClick={() => {
                        setExpanded(false)
                        openSettings()
                      }}
                    >
                      <UserPen size={18} /> دەستکاری زانیارییەکان
                    </button>
                    <Backup notify={notify} onClick={() => setExpanded(false)}>
                      <DatabaseBackup size={18} /> داگرتنی پاشەکەوت
                    </Backup>
                  </>
                )}
                <button
                  className="own-password"
                  onClick={() => {
                    setExpanded(false)
                    password()
                  }}
                >
                  <KeyRound size={18} /> گۆڕینی وشەی نهێنی
                </button>
                <button
                  className="sign-out"
                  onClick={() => {
                    setExpanded(false)
                    logout()
                  }}
                >
                  <LogOut size={18} /> چوونەدەرەوە
                </button>
                <div className="shortcuts">
                  <span>
                    گەڕانی کاڵا<kbd>F2</kbd>
                  </span>
                  <span>
                    پارەدان<kbd>F9</kbd>
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}

function Splash({ failed = false }: { failed?: boolean }) {
  return (
    <main className="splash">
      <img alt="" src="/logo.svg" width="48" height="50" />
      {failed ? (
        <>
          <p>{connectionError}</p>
          <button className="btn" onClick={() => location.reload()}>
            دووبارەکردنەوە
          </button>
        </>
      ) : (
        <div className="loading" />
      )}
    </main>
  )
}

function App() {
  const [current, setCurrent] = useState<Session>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    session('session')
      .then(setCurrent)
      .catch(() => setFailed(true))
  }, [])
  if (!current) return <Splash failed={failed} />
  if (!current.user)
    return (
      <Welcome
        key={String(current.setup)}
        setup={current.setup}
        enter={setCurrent}
      />
    )
  return (
    <Workspace
      user={current.user}
      expire={() => setCurrent({ setup: false, user: null })}
    />
  )
}

function Workspace({ user, expire }: { user: Account; expire: () => void }) {
  const manager = user.role === 'manager'
  const [changingPassword, setChangingPassword] = useState(false)
  async function readState() {
    if (standalone) return readOffline()
    const res = await fetch('/api/state', {
      headers: expectedUser(user.id),
      cache: 'no-store',
    })
    if (!res.ok)
      throw Object.assign(new Error(connectionError), { status: res.status })
    return (await res.json()) as State
  }
  const [page, setPage] = useState(0)
  const [data, setData] = useState<State>()
  const [failed, setFailed] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [receipt, setReceipt] = useState<{ id: number; fresh: boolean }>()
  const [toast, setToast] = useState<{ text: string; error: boolean }>()
  const toastTimer = useRef(0)
  const busy = useRef(false)
  const notify: Notify = (text, error = false) => {
    window.clearTimeout(toastTimer.current)
    // Render errors above the active native dialog, and successes after the form closes.
    if (error) setToast({ text, error })
    else window.requestAnimationFrame(() => setToast({ text, error }))
    toastTimer.current = window.setTimeout(
      () => setToast(undefined),
      error ? 4600 : 2600,
    )
  }
  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const next = await readState()
        if (active) setData(next)
      } catch (err) {
        if (active) {
          if (signedOut(err)) expire()
          else setFailed(true)
        }
      }
    }
    const verify = async () => {
      try {
        const next = await session('session')
        if (active && next.user?.id !== user.id) expire()
      } catch {
        /* Failed requests are reported when the next operation is attempted. */
      }
    }
    load()
    const check = () => {
      if (!document.hidden) verify()
    }
    const interval = window.setInterval(check, 15000)
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      active = false
      window.clearInterval(interval)
      window.clearTimeout(toastTimer.current)
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [user.id])
  async function logout() {
    try {
      await session('logout', {}, user.id)
      expire()
    } catch (e) {
      if (signedOut(e)) expire()
      else notify(message(e), true)
    }
  }
  const mutate: Mutate = async (url, body, method = 'POST', stock) => {
    if (busy.current) return
    busy.current = true
    try {
      if (standalone) {
        const next = await changeOffline(url, body, method, stock)
        setData(next)
        return next
      }
      const res = await fetch('/api/' + url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...expectedUser(user.id),
          ...(stock != null ? { 'If-Match': '"' + stock + '"' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      })
      const result = await res.json()
      if (!res.ok) {
        if (res.status === 401) {
          expire()
          return
        }
        if (res.status === 409 || res.status === 404) setData(await readState())
        notify(result.error || connectionError, true)
        return
      }
      setData(result)
      return result
    } catch (e) {
      if (signedOut(e)) {
        expire()
        return
      }
      if (standalone) {
        notify(
          e instanceof Error && !(e instanceof DOMException)
            ? e.message
            : connectionError,
          true,
        )
        const fresh = await readState().catch(() => null)
        if (fresh) setData(fresh)
      } else notify(connectionError, true)
    } finally {
      busy.current = false
    }
  }
  const go = (n: number) => {
    setPage(n)
    window.scrollTo(0, 0)
  }
  if (!data) return <Splash failed={failed} />
  const { products, sales, settings } = data
  const sale = receipt && sales.find((s) => s.id === receipt.id)
  const historyProps = {
    sales,
    openReceipt: (sale: Sale) => setReceipt({ id: sale.id, fresh: false }),
  }
  return (
    <>
      <Header
        user={user}
        logout={logout}
        password={() => setChangingPassword(true)}
        page={page}
        go={go}
        notify={notify}
        settings={settings}
        openSettings={() => setSettingsOpen(true)}
      />
      {page === 0 && (
        <Register
          {...{ products, sales, mutate, notify }}
          user={user}
          openInventory={manager ? () => go(1) : undefined}
          onPaid={(id) => setReceipt({ id, fresh: true })}
        />
      )}
      {manager && page === 1 && <Inventory {...{ products, mutate, notify }} />}
      {page === 2 && <History {...historyProps} manager={manager} />}
      {manager && page === 3 && (
        <>
          <Books data={data} mutate={mutate} />
          <Reports {...historyProps} />
        </>
      )}
      {manager && page === 4 && <Accounts {...{ user, notify, expire }} />}
      {changingPassword && (
        <AccountForm
          {...{ user, notify, expire }}
          mode="own"
          close={() => setChangingPassword(false)}
        />
      )}
      {manager && settingsOpen && (
        <SettingsDialog
          {...{ mutate, notify, settings }}
          close={() => setSettingsOpen(false)}
        />
      )}
      {sale && (
        <Receipt
          manager={manager}
          sale={sale}
          fresh={receipt!.fresh}
          settings={sale.settings ?? settings}
          {...{ mutate, notify }}
          close={() => setReceipt(undefined)}
        />
      )}
      {toast &&
        createPortal(
          <div
            role="status"
            className={'toast' + (toast.error ? ' error' : '')}
          >
            {toast.error ? (
              <CircleAlert size={19} />
            ) : (
              <CheckCircle2 size={19} />
            )}
            {toast.text}
            <button aria-label="داخستن" onClick={() => setToast(undefined)}>
              <X size={16} />
            </button>
          </div>,
          Array.from(document.querySelectorAll('dialog[open]')).at(-1) ??
            document.body,
        )}
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
