import { describe, test, expect, beforeAll, afterAll } from 'bun:test'
import { mkdtemp, rm } from 'fs/promises'
import { tmpdir } from 'os'
import path from 'path'
import { SignJWT } from 'jose'
import { io as connectSocket, Socket } from 'socket.io-client'
import { createRuntime, listen } from './app'
import { getConfig } from './lib/config'
import { loadShowtimes, isPastShowtime } from './lib/showtimes'
import { seatService } from './modules/seats/service'
import { showtimeInstant, venueDate } from '../src/utils/venueTime'

const envKeys = ['ACCESS_TOKEN_SECRET', 'REFRESH_TOKEN_SECRET', 'GOOGLE_CLIENT_ID', 'FRONTEND_URL', 'CINEMA_DATA_DIR']
const savedEnv: Record<string, string | undefined> = {}

let dataDir = ''
let runtime: ReturnType<typeof createRuntime>
let server: ReturnType<typeof listen>
let port = 0

function post(url: string, body: unknown, token?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (token) headers.authorization = `Bearer ${token}`
  return runtime.app.handle(new Request(`http://localhost${url}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  }))
}

function connect(token?: string): Promise<{ socket?: Socket; error?: string }> {
  return new Promise(resolve => {
    const socket = connectSocket(`http://localhost:${port}`, {
      transports: ['websocket'],
      reconnection: false,
      auth: token ? { token } : {}
    })
    socket.once('connect', () => resolve({ socket }))
    socket.once('connect_error', err => {
      socket.close()
      resolve({ error: err.message })
    })
  })
}

function waitForEvent<T>(socket: Socket, event: string): Promise<T> {
  return new Promise(resolve => socket.once(event, resolve))
}

beforeAll(async () => {
  for (const key of envKeys) savedEnv[key] = process.env[key]
  dataDir = await mkdtemp(path.join(tmpdir(), 'cinemahub-test-'))
  process.env.ACCESS_TOKEN_SECRET = 'test-access-secret-' + crypto.randomUUID()
  process.env.REFRESH_TOKEN_SECRET = 'test-refresh-secret-' + crypto.randomUUID()
  process.env.GOOGLE_CLIENT_ID = 'test-google-client-id'
  process.env.FRONTEND_URL = 'http://localhost:5173'
  process.env.CINEMA_DATA_DIR = dataDir
  runtime = createRuntime()
  server = listen(runtime, 0)
  port = server.server!.port!
})

afterAll(async () => {
  server.stop()
  await rm(dataDir, { recursive: true, force: true })
  for (const key of envKeys) {
    if (savedEnv[key] === undefined) delete process.env[key]
    else process.env[key] = savedEnv[key]
  }
})

describe('startup config', () => {
  test('fails without token secrets', () => {
    delete process.env.ACCESS_TOKEN_SECRET
    expect(() => getConfig()).toThrow()
    process.env.ACCESS_TOKEN_SECRET = savedEnv.ACCESS_TOKEN_SECRET || 'restored-access'
    delete process.env.REFRESH_TOKEN_SECRET
    expect(() => getConfig()).toThrow()
    process.env.REFRESH_TOKEN_SECRET = savedEnv.REFRESH_TOKEN_SECRET || 'restored-refresh'
  })
})

describe('auth', () => {
  test('wrong password returns 401 JSON', async () => {
    const username = 'alice'
    const reg = await post('/auth/register', {
      username, email: 'alice@example.com', password: 'correct-horse', firstName: 'Alice', lastName: 'A'
    })
    expect(reg.status).toBe(201)

    const dup = await post('/auth/register', { username, email: 'other@example.com', password: 'x' })
    expect(dup.status).toBe(409)
    expect((await dup.json()).error).toBe('ACCOUNT_EXISTS')

    const res = await post('/auth/login', { usernameOrEmail: username, password: 'wrong' })
    expect(res.status).toBe(401)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(await res.json()).toEqual({ error: 'BAD_CREDENTIALS', message: 'Invalid username or password' })
  })

  test('forged Google request fails', async () => {
    const forged = await post('/auth/google', { credential: 'not-a-google-token' })
    expect(forged.status).toBe(401)
    expect((await forged.json()).error).toBe('INVALID_GOOGLE_TOKEN')

    // Old client-supplied profile payload is rejected by validation
    const spoofed = await post('/auth/google', {
      email: 'admin@gmail.com', googleId: '123', firstName: 'Not', lastName: 'Admin'
    })
    expect(spoofed.status).toBe(400)
    expect((await spoofed.json()).error).toBe('INVALID_INPUT')
  })

  test('concurrent logins keep every refresh token', async () => {
    const username = 'frank'
    const password = 'correct-horse'
    const reg = await post('/auth/register', { username, email: 'frank@example.com', password })
    expect(reg.status).toBe(201)
    const logins = await Promise.all(
      Array.from({ length: 5 }, () => post('/auth/login', { usernameOrEmail: username, password }))
    )
    const refreshTokens = await Promise.all(logins.map(async res => {
      expect(res.status).toBe(200)
      return (await res.json()).refreshToken as string
    }))
    for (const refreshToken of refreshTokens) {
      const res = await post('/auth/refresh', { refreshToken })
      expect(res.status).toBe(200)
    }
  })

  test('token signed with old default secret is rejected', async () => {
    const oldToken = await new SignJWT({ id: 1, username: 'Manager', role: 'admin' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(new TextEncoder().encode('access-secret-example'))
    const res = await runtime.app.handle(new Request('http://localhost/auth/profile', {
      headers: { authorization: `Bearer ${oldToken}` }
    }))
    expect(res.status).toBe(401)
    expect((await res.json()).error).toBe('INVALID_TOKEN')
  })

  test('public user file is not served', async () => {
    const res = await runtime.app.handle(new Request('http://localhost/users-data.json'))
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.error).toBe('NOT_FOUND')
    expect(JSON.stringify(body)).not.toContain('password')
  })
})

describe('showtime times', () => {
  test('venue date and showtime instant use Melbourne time', () => {
    expect(venueDate(0, new Date('2026-12-29T15:00:00Z'))).toBe('2026-12-30')
    expect(showtimeInstant('2026-12-30', '20:30').toISOString()).toBe('2026-12-30T09:30:00.000Z')
    expect(showtimeInstant('2026-07-01', '20:30').toISOString()).toBe('2026-07-01T10:30:00.000Z')
  })

  test('seed showtimes resolve to current venue dates', async () => {
    const showtimes = await loadShowtimes()
    expect(showtimes.length).toBeGreaterThan(0)
    expect(showtimes.every(s => /^\d{4}-\d{2}-\d{2}$/.test(s.date))).toBe(true)
    const today = showtimes.filter(s => s.dayOffset === 0)
    expect(today.length).toBeGreaterThan(0)
    expect(today.every(s => s.date === venueDate(0))).toBe(true)
  })
})

describe('socket auth', () => {
  test('unauthenticated socket cannot connect or lock a seat', async () => {
    const result = await connect()
    expect(result.socket).toBeUndefined()
    expect(result.error).toBe('Unauthorized')
  })

  test('forged-token socket is rejected', async () => {
    const result = await connect('forged-token')
    expect(result.socket).toBeUndefined()
    expect(result.error).toBe('Unauthorized')
  })

  const futureShowtime = async () => (await loadShowtimes()).find(s => !isPastShowtime(s))

  test('authenticated socket can lock, and a second user gets lock-failed', async () => {
    const showtime = await futureShowtime()
    expect(showtime).toBeDefined()
    if (!showtime) throw new Error('No future showtime in seed data')
    const reg = await post('/auth/register', {
      username: 'bob', email: 'bob@example.com', password: 'correct-horse'
    })
    const { accessToken } = await reg.json()
    const reg2 = await post('/auth/register', {
      username: 'carol', email: 'carol@example.com', password: 'correct-horse'
    })
    const second = await reg2.json()

    const a = await connect(accessToken)
    const b = await connect(second.accessToken)
    expect(a.socket).toBeDefined()
    expect(b.socket).toBeDefined()

    const initial = waitForEvent<any[]>(a.socket!, 'initial-locked-seats')
    a.socket!.emit('join-showtime', { showtimeId: showtime.id })
    expect(Array.isArray(await initial)).toBe(true)
    const initialB = waitForEvent<any[]>(b.socket!, 'initial-locked-seats')
    b.socket!.emit('join-showtime', { showtimeId: showtime.id })
    await initialB

    const locked = waitForEvent<any>(a.socket!, 'lock-success')
    a.socket!.emit('lock-seat', { showtimeId: showtime.id, seat: 'A-1' })
    expect((await locked).seat).toBe('A-1')

    const rejected = waitForEvent<any>(b.socket!, 'lock-failed')
    b.socket!.emit('lock-seat', { showtimeId: showtime.id, seat: 'A-1' })
    expect((await rejected).error).toBeTruthy()

    a.socket!.close()
    b.socket!.close()
  })

  test('malformed socket payloads return seat-error and keep the server alive', async () => {
    const showtime = await futureShowtime()
    expect(showtime).toBeDefined()
    if (!showtime) throw new Error('No future showtime in seed data')
    const reg = await post('/auth/register', {
      username: 'dave', email: 'dave@example.com', password: 'correct-horse'
    })
    expect(reg.status).toBe(201)
    const { accessToken } = await reg.json()
    const { socket } = await connect(accessToken)
    expect(socket).toBeDefined()

    for (const event of ['join-showtime', 'lock-seat', 'unlock-seat', 'confirm-booking', 'leave-showtime']) {
      const error = waitForEvent<any>(socket!, 'seat-error')
      socket!.emit(event)
      expect((await error).event).toBe(event)
    }

    const badSeats = waitForEvent<any>(socket!, 'seat-error')
    socket!.emit('confirm-booking', { showtimeId: showtime.id, seats: 123 })
    expect((await badSeats).event).toBe('confirm-booking')

    const initial = waitForEvent<any[]>(socket!, 'initial-locked-seats')
    socket!.emit('join-showtime', { showtimeId: showtime.id })
    expect(Array.isArray(await initial)).toBe(true)
    socket!.close()
  })

  test('socket disconnects at token expiry and keeps its seat locks', async () => {
    const showtime = await futureShowtime()
    expect(showtime).toBeDefined()
    if (!showtime) throw new Error('No future showtime in seed data')
    const secret = new TextEncoder().encode(process.env.ACCESS_TOKEN_SECRET!)
    const expiringToken = await new SignJWT({ id: 900001, username: 'short', role: 'user' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + 3)
      .sign(secret)
    const otherToken = await new SignJWT({ id: 900002, username: 'other', role: 'user' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(secret)
    const a = await connect(expiringToken)
    const b = await connect(otherToken)
    expect(a.socket).toBeDefined()
    expect(b.socket).toBeDefined()
    try {
      const initialA = waitForEvent<any[]>(a.socket!, 'initial-locked-seats')
      a.socket!.emit('join-showtime', { showtimeId: showtime.id })
      await initialA
      const initialB = waitForEvent<any[]>(b.socket!, 'initial-locked-seats')
      b.socket!.emit('join-showtime', { showtimeId: showtime.id })
      await initialB

      const locked = waitForEvent<any>(a.socket!, 'lock-success')
      a.socket!.emit('lock-seat', { showtimeId: showtime.id, seat: 'A-2' })
      await locked

      const disconnected = new Promise<string>(resolve => a.socket!.once('disconnect', resolve))
      expect(await disconnected).toBe('io server disconnect')
      expect(a.socket!.connected).toBe(false)

      // The lock stays in place while the client refreshes its token and reconnects.
      const rejected = waitForEvent<any>(b.socket!, 'lock-failed')
      b.socket!.emit('lock-seat', { showtimeId: showtime.id, seat: 'A-2' })
      expect((await rejected).error).toBeTruthy()
    } finally {
      a.socket?.close()
      b.socket?.close()
      seatService.clearShowtime(String(showtime.id))
    }
  }, 8000)

  test('logout disconnects the user sockets', async () => {
    const reg = await post('/auth/register', {
      username: 'erin', email: 'erin@example.com', password: 'correct-horse'
    })
    expect(reg.status).toBe(201)
    const { accessToken, refreshToken } = await reg.json()
    const { socket } = await connect(accessToken)
    expect(socket).toBeDefined()
    const disconnected = new Promise<string>(resolve => socket!.once('disconnect', resolve))
    const res = await post('/auth/logout', { refreshToken })
    expect(res.status).toBe(200)
    expect(await disconnected).toBe('io server disconnect')
    socket!.close()
  })
})
