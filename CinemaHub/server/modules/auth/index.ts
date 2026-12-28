import { Elysia } from 'elysia'
import { AuthService } from './service'
import { AuthModel } from './model'
import { AppError } from '../../lib/errors'

function bearerToken(request: Request) {
  const auth = request.headers.get('authorization')
  if (!auth || !auth.startsWith('Bearer ')) {
    throw new AppError(401, 'UNAUTHORIZED', 'Missing auth token')
  }
  return auth.slice('Bearer '.length)
}

export const auth = new Elysia({ prefix: '/auth' })
  .post('/register', async ({ body, status }) => {
    return status(201, await AuthService.register(body))
  }, { body: AuthModel.registerBody })

  .post('/login', async ({ body }) => {
    return AuthService.login(body)
  }, { body: AuthModel.loginBody })

  .post('/google', async ({ body }) => {
    return AuthService.googleAuthenticate(body)
  }, { body: AuthModel.googleBody })

  .post('/refresh', async ({ body }) => {
    return AuthService.refresh((body as any).refreshToken)
  }, { body: AuthModel.refreshBody })

  .post('/logout', async ({ body }) => {
    return AuthService.logout((body as any).refreshToken)
  }, { body: AuthModel.refreshBody })

  .get('/profile', async ({ request }) => {
    return AuthService.profile(bearerToken(request))
  })

export default auth
