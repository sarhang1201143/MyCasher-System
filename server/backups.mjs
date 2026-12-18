import { randomUUID } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
  unlink,
} from 'node:fs/promises'
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path'
import { DatabaseSync, backup } from 'node:sqlite'

const pattern =
  /^cashier-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-[a-f\d]{8}\.sqlite$/

function setting(value, fallback, max, name) {
  const n = Number(value ?? fallback)
  if (!Number.isInteger(n) || n < 1 || n > max)
    throw Error(name + ' must be between 1 and ' + max)
  return n
}

// Resolve existing ancestors as well as the leaf to catch symlinks into the web root.
function canonical(path) {
  if (existsSync(path)) return realpathSync(path)
  const parent = dirname(path)
  if (parent === path) return path
  return join(canonical(parent), basename(path))
}

export function privatePath(path, staticDir) {
  const file = canonical(resolve(path))
  const rel = relative(canonical(resolve(staticDir)), file)
  if (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)) {
    throw Error(
      'Keep credentials, data and backups outside the public web directory.',
    )
  }
  return file
}

export function backupOptions(dbPath, staticDir, env = process.env) {
  const root = env.BACKUP_DIR || join(dirname(dbPath), 'backups')
  const directory = privatePath(join(root, basename(dbPath)), staticDir)
  return {
    directory,
    intervalMs:
      setting(
        env.BACKUP_INTERVAL_MINUTES,
        30,
        1440,
        'BACKUP_INTERVAL_MINUTES',
      ) * 60_000,
    keep: setting(env.BACKUP_KEEP, 48, 10000, 'BACKUP_KEEP'),
  }
}

function verify(file) {
  const copy = new DatabaseSync(file)
  try {
    // Single-file restore without WAL sidecars. Only the snapshot is changed.
    copy.exec('PRAGMA journal_mode=DELETE')
    if (
      copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
      copy.prepare('PRAGMA foreign_key_check').get()
    ) {
      throw Error('SQLite snapshot verification failed.')
    }
  } finally {
    copy.close()
  }
}

async function saveSnapshot(source, directory, keep) {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const tmp = await mkdtemp(join(directory, '.pending-'))
  const part = join(tmp, 'pending.sqlite')
  const date = new Date().toISOString().replaceAll(':', '-')
  const name = 'cashier-' + date + '-' + randomUUID().slice(0, 8) + '.sqlite'
  const target = join(directory, name)
  try {
    // Use the online backup API. Copying a live SQLite file can lose committed WAL entries.
    await backup(source, part)
    await chmod(part, 0o600)
    verify(part)
    await rename(part, target)
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }

  // Prune only our own older snapshots, and never discard the new verified copy.
  const previous = (await readdir(directory, { withFileTypes: true }))
    .filter(
      (item) => item.isFile() && item.name !== name && pattern.test(item.name),
    )
    .map((item) => item.name)
    .sort()
    .reverse()
  for (const old of previous.slice(keep - 1)) await unlink(join(directory, old))
  return target
}

export async function startBackups(
  dbPath,
  { directory, intervalMs, keep },
  onError = console.error,
) {
  if (dbPath === ':memory:') return
  // A dedicated reader observes commits from the POS and any other writer.
  const source = new DatabaseSync(dbPath, { readOnly: true })
  const changed = source.prepare('PRAGMA data_version')
  let lastVersion
  let pending
  async function snapshot() {
    const version = changed.get().data_version
    if (version === lastVersion) return
    const result = await saveSnapshot(source, directory, keep)
    lastVersion = version
    return result
  }
  try {
    await snapshot()
  } catch (error) {
    source.close()
    throw error
  }

  const timer = setInterval(() => {
    if (pending) return
    pending = snapshot()
      .catch((error) =>
        onError('Automatic backup failed. Retrying next interval.', error),
      )
      .finally(() => {
        pending = undefined
      })
  }, intervalMs)
  timer.unref()
  return {
    async stop() {
      clearInterval(timer)
      try {
        await pending
        await snapshot()
      } finally {
        source.close()
      }
    },
  }
}
