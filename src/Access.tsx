import { useState, useEffect, type FormEvent, useId } from 'react'
import {
  ArrowLeft,
  UserPlus,
  ShieldCheck,
  KeyRound,
  CircleAlert,
  Eye,
  EyeOff,
  UserRound,
  Check,
  LockKeyhole,
  AtSign,
  UserRoundCheck,
  UserRoundX,
  ShoppingBag,
} from 'lucide-react'
import { Confirm, Modal, type Account, type Notify, type Session } from './shared'
import { accounts, message, session, signedOut } from './session'
import till from './cashier.webp'

export const roles = { manager: 'مەنەجەر', cashier: 'کاشێر' }
const roleHelp = {
  manager: 'بەڕێوەبردنی هەژمارەکان، کاڵا، ڕاپۆرت، ڕێکخستن و گەڕاندنەوەی پسووڵە.',
  cashier: 'فرۆشتن، داشکاندن و بینین و چاپکردنی پسووڵەکانی خۆی.',
}

function Password({
  label,
  name = 'password',
  current = false,
}: {
  label: string
  name?: string
  current?: boolean
}) {
  const [visible, setVisible] = useState(false)
  const id = useId()
  return (
    <div className="access-field">
      <label htmlFor={id}>{label}</label>
      <div className="access-input">
        <LockKeyhole size={18} />
        <input
          className="field"
          type={visible ? 'text' : 'password'}
          id={id}
          name={name}
          dir="ltr"
          maxLength={128}
          autoComplete={current ? 'current-password' : 'new-password'}
          placeholder={
            current ? 'وشەی نهێنی بنووسە' : name === 'confirm' ? 'دووبارە بینووسەوە' : 'لانی کەم ٨ پیت'
          }
          required
        />
        <button
          type="button"
          aria-label={visible ? 'شاردنەوەی وشەی نهێنی' : 'پیشاندانی وشەی نهێنی'}
          aria-pressed={visible}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </div>
  )
}

function IdentityFields({ login = false }: { login?: boolean }) {
  return (
    <>
      {!login && (
        <label className="access-field">
          ناوی تەواو
          <span className="access-input">
            <UserRound size={18} />
            <input
              className="field"
              autoComplete="name"
              name="name"
              maxLength={80}
              placeholder="ناوی سەر پسووڵە"
              required
            />
          </span>
        </label>
      )}
      <label className="access-field">
        ناوی بەکارهێنەر
        <span className="access-input">
          <AtSign size={18} />
          <input
            name="username"
            className="field"
            autoCapitalize="none"
            autoComplete="username"
            spellCheck={false}
            maxLength={40}
            placeholder={login ? 'ناوی بەکارهێنەرت بنووسە' : 'لانی کەم ٣ پیت، بەبێ بۆشایی'}
            required
          />
        </span>
      </label>
    </>
  )
}
function SecretPair() {
  return (
    <>
      <Password label="وشەی نهێنی" />
      <Password label="دووبارەکردنەوەی وشەی نهێنی" name="confirm" />
    </>
  )
}

function checkSecret(values: FormData) {
  const password = String(values.get('password'))
  if (password.length < 8 || !password.trim()) throw Error('وشەی نهێنی دەبێت لانی کەم ٨ پیت بێت.')
  if (password !== values.get('confirm')) throw Error('هەردوو وشەی نهێنی دەبێت وەک یەک بن.')
  return password
}
function credentials(values: FormData) {
  const name = String(values.get('name')).trim(),
    username = String(values.get('username')).normalize('NFKC').trim()
  if (!name) throw Error('ناوی تەواو بنووسە.')
  if (!/^[\p{L}\p{N}_.-]{3,40}$/u.test(username))
    throw Error('ناوی بەکارهێنەر دەبێت لە ٣ تا ٤٠ پیت یان ژمارە بێت. خاڵ، هێڵ و ژێرهێڵیش ڕێگەپێدراون.')
  return { name, username, password: checkSecret(values) }
}

function Alert({ text }: { text: string }) {
  return text ? (
    <p role="alert" className="access-error">
      <CircleAlert size={18} />
      {text}
    </p>
  ) : null
}

type WelcomeProps = { setup: boolean; enter: (session: Session) => void }
export function Welcome({ setup, enter }: WelcomeProps) {
  const [manager, setManager] = useState<Account>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    setError('')
    const values = new FormData(e.currentTarget)
    try {
      if (manager) {
        await accounts(manager.id, { ...credentials(values), role: 'cashier' })
        enter({ user: manager, setup: false })
      } else if (setup) {
        const result = await session('setup', credentials(values))
        if (result.user) setManager(result.user)
      } else {
        enter(
          await session('login', {
            username: String(values.get('username')).trim(),
            password: values.get('password'),
          }),
        )
      }
    } catch (e) {
      if (manager && signedOut(e)) enter({ setup: false, user: null })
      else setError(message(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <main className="access-screen">
      <section className="access-card">
        <div className="access-content">
          <header>
            <div className="brand">
              <img src="/logo.svg" width={36} height={38} alt="" />
              کاشێر
            </div>
            {setup && (
              <div className="access-progress" aria-label={manager ? 'هەنگاوی دووەم' : 'هەنگاوی یەکەم'}>
                <span className="active" />
                <span className={manager ? 'active' : ''} />
              </div>
            )}
          </header>
          <div className="access-heading">
            <h1>{manager ? 'هەژماری کاشێر (یوزەر)' : setup ? 'هەژماری مەنەجەر' : 'چوونەژوورەوە'}</h1>
            <p>
              {manager
                ? 'هەژماری مەنەجەر دروست کرا. ئێستا دەتوانیت هەژمارێک بۆ کاشێر دروست بکەیت.'
                : setup
                  ? 'بۆ دەستپێکردن هەژماری خۆت دروست بکە. پاشان دەتوانیت کاشێر زیاد بکەیت.'
                  : 'بە هەژماری مەنەجەر یان کاشێر بچۆ ژوورەوە.'}
            </p>
          </div>
          <form
            className="access-form"
            key={manager ? 'cashier' : setup ? 'setup' : 'login'}
            onSubmit={submit}
          >
            <IdentityFields login={!setup} />
            {setup ? <SecretPair /> : <Password current label="وشەی نهێنی" />}
            <Alert text={error} />
            <button className="btn primary access-go" disabled={saving}>
              {saving
                ? 'چاوەڕێ بکە…'
                : manager
                  ? 'زیادکردنی کاشێر'
                  : setup
                    ? 'دروستکردنی هەژماری مەنەجەر'
                    : 'چوونەژوورەوە'}{' '}
              <ArrowLeft size={19} />
            </button>
            {manager && (
              <button
                type="button"
                className="skip-account"
                disabled={saving}
                onClick={() => enter({ user: manager, setup: false })}
              >
                دواتر کاشێر زیاد دەکەم
              </button>
            )}
          </form>
        </div>
        <div className="access-art">
          <img alt="" src={till} />
        </div>
      </section>
    </main>
  )
}

type AccountProps = { user: Account; notify: Notify; expire: () => void }
type EditProps = AccountProps & {
  close: () => void
  updated?: (users: Account[]) => void
  mode: 'add' | 'own' | Account
}
export function AccountForm({ user, notify, expire, mode, close, updated }: EditProps) {
  const [saving, setSaving] = useState(false),
    [error, setError] = useState('')
  const [role, setRole] = useState<Account['role']>('cashier')
  const add = mode === 'add',
    own = mode === 'own'
  const title = add ? 'هەژماری نوێ' : own ? 'گۆڕینی وشەی نهێنی' : 'وشەی نهێنی نوێ'
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (saving) return
    setError('')
    setSaving(true)
    const values = new FormData(e.currentTarget)
    try {
      if (mode === 'add') updated?.(await accounts(user.id, { ...credentials(values), role }))
      else if (mode === 'own')
        await session(
          'password',
          { currentPassword: values.get('currentPassword'), password: checkSecret(values) },
          user.id,
        )
      else updated?.(await accounts(user.id, { password: checkSecret(values) }, mode.id))
      notify(add ? 'هەژمارەکە دروست کرا' : 'وشەی نهێنی گۆڕا')
      close()
    } catch (e) {
      if (signedOut(e) && !(await session('session').catch(() => null))?.user) expire()
      else setError(message(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal title={title} onClose={() => !saving && close()}>
      <form onSubmit={submit} className="account-form modal-body">
        {add && (
          <>
            <div className="role-choice">
              <div className="methods">
                <button type="button" aria-pressed={role === 'cashier'} onClick={() => setRole('cashier')}>
                  <ShoppingBag size={18} />
                  کاشێر
                </button>
                <button type="button" aria-pressed={role === 'manager'} onClick={() => setRole('manager')}>
                  <ShieldCheck size={18} />
                  مەنەجەر
                </button>
              </div>
              <p>{roleHelp[role]}</p>
            </div>
            <IdentityFields />
          </>
        )}
        {typeof mode === 'object' && (
          <p className="hint">
            وشەی نهێنی نوێ بۆ «{mode.name}» دابنێ. دەبێت بە وشەی نوێ دووبارە بچێتەوە ژوورەوە.
          </p>
        )}
        {own && <Password current name="currentPassword" label="وشەی نهێنی ئێستا" />}
        <SecretPair />
        <Alert text={error} />
        <footer className="actions">
          <button className="btn primary" disabled={saving}>
            <Check size={17} />
            {add ? 'دروستکردن' : 'پاشەکەوتکردن'}
          </button>
          <button type="button" className="btn" onClick={close} disabled={saving}>
            پاشگەزبوونەوە
          </button>
        </footer>
      </form>
    </Modal>
  )
}

export function Accounts(props: AccountProps) {
  const { user, notify, expire } = props
  const [users, setUsers] = useState<Account[]>()
  const [failed, setFailed] = useState('')
  const [edit, setEdit] = useState<EditProps['mode']>()
  const [toggle, setToggle] = useState<Account>()
  async function load() {
    setFailed('')
    try {
      setUsers(await accounts(user.id))
    } catch (e) {
      if (signedOut(e)) expire()
      else setFailed(message(e))
    }
  }
  useEffect(() => {
    load()
  }, [user.id])
  async function change(account: Account) {
    try {
      setUsers(await accounts(user.id, { active: !account.active }, account.id))
      setToggle(undefined)
      notify(account.active ? 'هەژمارەکە وەستێنرا' : 'هەژمارەکە چالاک کرایەوە')
    } catch (e) {
      if (signedOut(e)) expire()
      else notify(message(e), true)
    }
  }
  return (
    <main className="page accounts-page">
      <div className="page-heading">
        <h1>هەژمارەکان</h1>
        <button className="btn primary new-account" onClick={() => setEdit('add')}>
          <UserPlus size={19} />
          هەژماری نوێ
        </button>
      </div>
      <section className="panel staff">
        {failed ? (
          <div className="empty">
            <p>{failed}</p>
            <button className="btn" onClick={load}>
              دووبارەکردنەوە
            </button>
          </div>
        ) : !users ? (
          <div className="empty">
            <div className="loading" />
          </div>
        ) : (
          users.map((account) => {
            const manager = account.role === 'manager',
              own = account.id === user.id
            return (
              <div className="staff-line" key={account.id}>
                <div className="staff-name">
                  <span className={'staff-icon ' + account.role}>
                    {manager ? <ShieldCheck size={21} /> : <UserRound size={21} />}
                  </span>
                  <div>
                    <strong>
                      {account.name}
                      {own && <small> (تۆ)</small>}
                    </strong>
                    <bdi dir="ltr">@{account.username}</bdi>
                  </div>
                </div>
                <span className="staff-role">{roles[account.role]}</span>
                <div>
                  <span className={'staff-status' + (account.active ? '' : ' inactive')}>
                    {account.active ? 'چالاک' : 'وەستاو'}
                  </span>
                </div>
                <div className="staff-actions">
                  <button className="btn reset-password" onClick={() => setEdit(own ? 'own' : account)}>
                    <KeyRound size={16} />
                    وشەی نهێنی
                  </button>
                  {!own && (
                    <button
                      className={'btn toggle-user' + (account.active ? ' stop' : '')}
                      onClick={() => setToggle(account)}
                    >
                      {account.active ? (
                        <>
                          <UserRoundX size={16} />
                          وەستاندن
                        </>
                      ) : (
                        <>
                          <UserRoundCheck size={16} />
                          چالاککردنەوە
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            )
          })
        )}
      </section>
      <div className="role-help">
        <div>
          <ShieldCheck size={19} />
          <strong>مەنەجەر</strong>
          <p>{roleHelp.manager}</p>
        </div>
        <div>
          <ShoppingBag size={19} />
          <strong>کاشێر</strong>
          <p>{roleHelp.cashier}</p>
        </div>
      </div>
      {edit && <AccountForm {...props} mode={edit} updated={setUsers} close={() => setEdit(undefined)} />}
      {toggle && (
        <Confirm
          title={toggle.active ? 'وەستاندنی هەژمار' : 'چالاککردنەوەی هەژمار'}
          action={toggle.active ? 'وەستاندن' : 'چالاککردنەوە'}
          onClose={() => setToggle(undefined)}
          onConfirm={() => change(toggle)}
        >
          {toggle.active
            ? 'دەستگەیشتنی «' + toggle.name + '» بە سیستەمەکە ڕابگیرێت؟ پسووڵەکانی پێشوو دەمێننەوە.'
            : 'هەژماری «' + toggle.name + '» چالاک بکرێتەوە؟'}
        </Confirm>
      )}
    </main>
  )
}
