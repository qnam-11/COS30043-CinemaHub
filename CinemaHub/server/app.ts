import { Elysia } from 'elysia'
import { cors } from '@elysiajs/cors'
import { Server as BunEngine } from '@socket.io/bun-engine'
import { Server as SocketIOServer } from 'socket.io'
import { auth } from './modules/auth'
import { setupSeatSocket } from './modules/seats/socket'
import { AppError } from './lib/errors'
import { getConfig } from './lib/config'

export function createRuntime() {
  const config = getConfig()

  const io = new SocketIOServer()
  const engine = new BunEngine({
    path: '/socket.io/',
    cors: { origin: config.frontendUrl, credentials: true, methods: ['GET', 'POST'] }
  })
  io.bind(engine)
  setupSeatSocket(io)

  const app = new Elysia()
    .use(cors({
      origin: config.frontendUrl,
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization']
    }))
    .onError(({ code, error, set }) => {
      if (error instanceof AppError) {
        set.status = error.status
        return { error: error.code, message: error.message }
      }
      if (code === 'VALIDATION' || code === 'PARSE') {
        set.status = 400
        return { error: 'INVALID_INPUT', message: 'Invalid input' }
      }
      if (code === 'NOT_FOUND') {
        set.status = 404
        return { error: 'NOT_FOUND', message: 'Not found' }
      }
      console.error(error)
      set.status = 500
      return { error: 'INTERNAL_ERROR', message: 'Internal server error' }
    })
    .get('/', () => ({ message: 'CinemaHub API' }))
    .use(auth)
    .all('/socket.io/', ({ request, server }) => engine.handleRequest(request, server as any))

  return { config, app, io, engine }
}

export function listen(runtime: ReturnType<typeof createRuntime>, port = runtime.config.port) {
  return runtime.app.listen({ port, ...runtime.engine.handler() } as any)
}
