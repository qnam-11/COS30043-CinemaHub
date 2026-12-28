import bcrypt from 'bcryptjs'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { readUsers, writeUsers, addRefreshToken, hasRefreshToken, removeRefreshToken, withDataLock } from '../../lib/db'
import { getConfig } from '../../lib/config'
import { AppError } from '../../lib/errors'
import { signAccessToken, signRefreshToken, verifyAccessToken, verifyRefreshToken } from '../../lib/tokens'
import { disconnectUserSockets } from '../seats/socket'

const googleJWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'), {
  timeoutDuration: 10000, // fail after 10 s instead of hanging forever
})

function nextUserId(users: any[]) {
  return Math.max(Date.now(), ...users.map(u => Number(u.id) || 0)) + 1
}

function uniqueUsername(users: any[], base: string) {
  let username = base
  let n = 1
  while (users.some(u => u.username === username)) {
    username = `${base}${n++}`
  }
  return username
}

function publicUser(user: any) {
  const { password: _pwd, ...safe } = user
  return safe
}

async function issueTokens(user: any) {
  const payload = { id: user.id, username: user.username, role: user.role }
  const accessToken = await signAccessToken(payload)
  const refreshToken = await signRefreshToken(payload)
  const { expiresAt } = await verifyRefreshToken(refreshToken)
  await addRefreshToken(refreshToken, expiresAt)
  return { user: publicUser(user), accessToken, refreshToken }
}

async function verifyGoogleCredential(credential: string) {
  const { googleClientId } = getConfig()
  if (!googleClientId) {
    throw new AppError(500, 'GOOGLE_NOT_CONFIGURED', 'Google sign-in is not configured')
  }
  try {
    const { payload } = await jwtVerify(credential, googleJWKS, {
      issuer: ['accounts.google.com', 'https://accounts.google.com'],
      audience: googleClientId
    })
    if (typeof payload.sub !== 'string' || typeof payload.email !== 'string' || payload.email_verified === false) {
      throw new Error('Missing or unverified claims')
    }
    return {
      sub: payload.sub,
      email: payload.email,
      firstName: typeof payload.given_name === 'string' ? payload.given_name : '',
      lastName: typeof payload.family_name === 'string' ? payload.family_name : ''
    }
  } catch (e) {
    if (e instanceof AppError) throw e
    throw new AppError(401, 'INVALID_GOOGLE_TOKEN', 'Invalid Google token')
  }
}

export const AuthService = {
  async register({ username, email, password, firstName, lastName }: any) {
    return withDataLock(async () => {
      const users = await readUsers()
      if (users.some((u: any) => u.username === username || u.email === email)) {
        throw new AppError(409, 'ACCOUNT_EXISTS', 'User with same username or email already exists')
      }
      const hashed = await bcrypt.hash(password, 10)
      const newUser = {
        id: nextUserId(users),
        username,
        email,
        password: hashed,
        firstName: firstName || '',
        lastName: lastName || '',
        provider: 'local',
        role: 'user'
      }
      users.push(newUser)
      await writeUsers(users)
      return issueTokens(newUser)
    })
  },

  async login({ usernameOrEmail, password }: any) {
    const users = await readUsers()
    const user = users.find((u: any) => u.username === usernameOrEmail || u.email === usernameOrEmail)
    if (!user || !user.password) {
      throw new AppError(401, 'BAD_CREDENTIALS', 'Invalid username or password')
    }
    const match = await bcrypt.compare(password, user.password)
    if (!match) {
      throw new AppError(401, 'BAD_CREDENTIALS', 'Invalid username or password')
    }
    return issueTokens(user)
  },

  async googleAuthenticate({ credential }: any) {
    const info = await verifyGoogleCredential(credential)
    return withDataLock(async () => {
      const users = await readUsers()
      let user = users.find((u: any) => u.googleId === info.sub)
      if (!user) {
        // Never link by email alone: a matching email may belong to a password account or an admin.
        if (users.some((u: any) => u.email === info.email)) {
          throw new AppError(409, 'EMAIL_IN_USE', 'An account with this email already exists. Sign in with your password.')
        }
        user = {
          id: nextUserId(users),
          username: uniqueUsername(users, info.email.split('@')[0]),
          email: info.email,
          password: null,
          firstName: info.firstName,
          lastName: info.lastName,
          provider: 'google',
          googleId: info.sub,
          role: 'user'
        }
        users.push(user)
        await writeUsers(users)
      }
      return issueTokens(user)
    })
  },

  async refresh(refreshToken: string) {
    if (!refreshToken) throw new AppError(400, 'INVALID_INPUT', 'refreshToken required')
    const { payload } = await verifyRefreshToken(refreshToken)
    if (!(await hasRefreshToken(refreshToken))) {
      throw new AppError(401, 'INVALID_TOKEN', 'Refresh token not recognized')
    }
    const users = await readUsers()
    const user = users.find((u: any) => u.id === payload.id)
    if (!user) throw new AppError(401, 'INVALID_TOKEN', 'User not found')
    const accessToken = await signAccessToken({ id: user.id, username: user.username, role: user.role })
    return { accessToken }
  },

  async logout(refreshToken: string) {
    if (!refreshToken) throw new AppError(400, 'INVALID_INPUT', 'refreshToken required')
    let userId: number | null = null
    try {
      userId = (await verifyRefreshToken(refreshToken)).payload.id
    } catch {}
    await removeRefreshToken(refreshToken)
    if (userId !== null) disconnectUserSockets(userId)
    return { message: 'Logged out' }
  },

  async profile(accessToken: string) {
    if (!accessToken) throw new AppError(401, 'UNAUTHORIZED', 'Missing auth token')
    const payload = await verifyAccessToken(accessToken)
    const users = await readUsers()
    const user = users.find((u: any) => u.id === payload.id)
    if (!user) throw new AppError(401, 'UNAUTHORIZED', 'User not found')
    return { user: publicUser(user) }
  }
}
