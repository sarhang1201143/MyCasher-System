import { useState, type ReactNode } from 'react'
import { FileUp } from 'lucide-react'
import { Confirm, type State, type Notify, type Mutate } from './shared'
import { backupOffline } from './offline'

const format = 'cashier-indexeddb-1'

function saveBackup(state: State) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const blob = new Blob([JSON.stringify({ format, state })], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'Cashier-' + stamp + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 15000)
}

type BackupProps = { notify: Notify; onClick?: () => void; children: ReactNode; className?: string }
export function Backup({ notify, onClick, children, className }: BackupProps) {
  if (import.meta.env.MODE !== 'offline')
    return (
      <a className={className} href="/api/backup" download onClick={onClick}>
        {children}
      </a>
    )
  return (
    <button
      className={className}
      type="button"
      onClick={async () => {
        try {
          saveBackup(await backupOffline())
          onClick?.()
        } catch {
          notify('پاشەکەوتەکە دانەگیرا. شوێنی بەتاڵی ئامێرەکەت بپشکنە.', true)
        }
      }}
    >
      {children}
    </button>
  )
}

export function ImportBackup({ mutate, notify }: { mutate: Mutate; notify: Notify }) {
  const [file, setFile] = useState<File>()
  return (
    <>
      <label className="btn backup">
        <FileUp size={19} />
        هێنانەوەی پاشەکەوت
        <input
          className="sr-only"
          type="file"
          accept=".json,application/json"
          onChange={(e) => {
            setFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </label>
      <p className="hint offline-note">
        داتاکان لەم وێبگەڕەدا هەڵدەگیرێن. پێش سڕینەوەی داتای وێبگەڕ یان گۆڕینی ئامێر، پاشەکەوتێک دابگرە.
        هەژمار و وشەی نهێنی لە پاشەکەوتی JSON دا نییە.
      </p>
      {file && (
        <Confirm
          title="هێنانەوەی پاشەکەوت"
          action="جێگرتنەوە"
          onClose={() => setFile(undefined)}
          onConfirm={async () => {
            try {
              const data = JSON.parse(await file.text())
              if (data?.format !== format || !data.state) throw Error()
              if (await mutate('restore', data.state)) {
                try {
                  for (const key of Object.keys(localStorage)) {
                    if (/^cashier\.(basket|favorites)\.v1(?:\.|$)/.test(key)) localStorage.removeItem(key)
                  }
                } catch {
                  /* Browser storage may be disabled. */
                }
                window.location.reload()
              }
            } catch {
              notify('فایلەکە پاشەکەوتی دروستی کاشێر نییە.', true)
            }
          }}
        >
          فایلی «{file.name}» جێگەی هەموو کاڵا و پسووڵە و ڕێکخستنەکانی ئێستا دەگرێتەوە. دڵنیایت؟ پێش هێنانەوە،
          کۆپییەک لە داتاکانی ئێستا دابگرە.
        </Confirm>
      )}
    </>
  )
}
