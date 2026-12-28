import fs from 'fs/promises'
import path from 'path'

type StoredRefreshToken = { tokenHash: string; expiresAt: number }

function dataDir() {
  return process.env.CINEMA_DATA_DIR || path.join(import.meta.dir, '..', 'data')
}

function usersPath() {
  return path.join(dataDir(), 'users.json')
}

function refreshTokensPath() {
  return path.join(dataDir(), 'refresh-tokens.json')
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf-8'))
  } catch (e: any) {
    if (e?.code === 'ENOENT') return fallback
    throw e
  }
}

async function writeJson(file: string, data: unknown) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, JSON.stringify(data, null, 2), 'utf-8')
}

// Serialises read-modify-write cycles so two simultaneous registrations cannot drop one user.
let queue: Promise<unknown> = Promise.resolve()
export function withDataLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn)
  queue = run.catch(() => {})
  return run
}

export async function readUsers(): Promise<any[]> {
  return readJson(usersPath(), [])
}

export async function writeUsers(users: any[]) {
  await writeJson(usersPath(), users)
}

// Separate queue: register/google hold withDataLock while calling these functions.
let tokenQueue: Promise<unknown> = Promise.resolve()
function withTokenLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = tokenQueue.then(fn, fn)
  tokenQueue = run.catch(() => {})
  return run
}

async function hashToken(token: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return Buffer.from(digest).toString('hex')
}

async function readStoredRefreshTokens(): Promise<StoredRefreshToken[]> {
  const tokens = await readJson<StoredRefreshToken[]>(refreshTokensPath(), [])
  const now = Date.now()
  return tokens.filter(t => t.expiresAt > now)
}

export async function addRefreshToken(token: string, expiresAt: number) {
  return withTokenLock(async () => {
    const tokens = await readStoredRefreshTokens()
    tokens.push({ tokenHash: await hashToken(token), expiresAt })
    await writeJson(refreshTokensPath(), tokens)
  })
}

export async function hasRefreshToken(token: string) {
  return withTokenLock(async () => {
    const hash = await hashToken(token)
    const tokens = await readStoredRefreshTokens()
    return tokens.some(t => t.tokenHash === hash)
  })
}

export async function removeRefreshToken(token: string) {
  return withTokenLock(async () => {
    const hash = await hashToken(token)
    const tokens = await readStoredRefreshTokens()
    await writeJson(refreshTokensPath(), tokens.filter(t => t.tokenHash !== hash))
  })
}
