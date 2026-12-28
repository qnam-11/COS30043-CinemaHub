import { SignJWT, jwtVerify } from 'jose'
import { getConfig } from './config'
import { AppError } from './errors'

export type TokenPayload = { id: number; username: string; role: string }
export type AccessTokenPayload = TokenPayload & { exp: number }

const encoder = new TextEncoder()

export async function signAccessToken(payload: TokenPayload) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(encoder.encode(getConfig().accessTokenSecret))
}

export async function signRefreshToken(payload: TokenPayload) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(encoder.encode(getConfig().refreshTokenSecret))
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload> {
  try {
    const { payload } = await jwtVerify(token, encoder.encode(getConfig().accessTokenSecret))
    if (typeof payload.id !== 'number') throw new Error('Invalid token payload')
    return {
      id: payload.id,
      username: String(payload.username),
      role: String(payload.role),
      exp: typeof payload.exp === 'number' ? payload.exp : 0
    }
  } catch (e) {
    if (e instanceof AppError) throw e
    throw new AppError(401, 'INVALID_TOKEN', 'Invalid or expired token')
  }
}

export async function verifyRefreshToken(token: string) {
  try {
    const { payload } = await jwtVerify(token, encoder.encode(getConfig().refreshTokenSecret))
    if (typeof payload.id !== 'number') throw new Error('Invalid token payload')
    return { payload: { id: payload.id, username: String(payload.username), role: String(payload.role) }, expiresAt: Number(payload.exp) * 1000 }
  } catch (e) {
    if (e instanceof AppError) throw e
    throw new AppError(401, 'INVALID_TOKEN', 'Invalid or expired refresh token')
  }
}
