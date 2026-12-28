import { t } from 'elysia'

export const AuthModel = {
  registerBody: t.Object({
    username: t.String(),
    email: t.String(),
    password: t.String(),
    firstName: t.Optional(t.String()),
    lastName: t.Optional(t.String())
  }),

  loginBody: t.Object({
    usernameOrEmail: t.String(),
    password: t.String()
  }),

  googleBody: t.Object({
    credential: t.String()
  }),

  refreshBody: t.Object({
    refreshToken: t.String()
  })
}

export type RegisterBody = typeof AuthModel.registerBody.static
export type LoginBody = typeof AuthModel.loginBody.static
export type GoogleBody = typeof AuthModel.googleBody.static
