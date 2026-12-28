import { createRuntime, listen } from './app'

const runtime = createRuntime()
listen(runtime)

console.log(`CinemaHub API and Socket.IO listening on http://localhost:${runtime.config.port}`)
