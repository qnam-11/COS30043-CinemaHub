/**
 * Socket.IO event handlers for real-time seat management.
 * Every connection must present a valid access token in handshake.auth.token;
 * the user id comes from that token, never from event payloads.
 */

import { Server as SocketIOServer, Socket } from 'socket.io'
import { seatService } from './service'
import { verifyAccessToken } from '../../lib/tokens'
import { findBookableShowtime } from '../../lib/showtimes'

const SEAT_PATTERN = /^[A-J]-(?:[1-9]|1[0-2])$/
const MAX_TIMEOUT = 2_147_483_647
const roomOf = (showtimeId: unknown) => `showtime-${showtimeId}`

let activeIO: SocketIOServer | null = null

export function disconnectUserSockets(userId: number) {
    activeIO?.in(`user-${userId}`).disconnectSockets(true)
}

function showtimeIdOf(value: unknown) {
    if (typeof value !== 'number' && typeof value !== 'string') throw new Error('Invalid showtimeId')
    const id = Number(value)
    if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid showtimeId')
    return String(id)
}

function seatOf(value: unknown) {
    if (typeof value !== 'string' || !SEAT_PATTERN.test(value)) throw new Error('Invalid seat')
    return value
}

function seatsOf(value: unknown) {
    if (!Array.isArray(value) || value.length === 0 || value.length > 10) throw new Error('Invalid seats')
    return value.map(seatOf)
}

function on(socket: Socket, event: string, handler: (p: Record<string, unknown>) => unknown) {
    socket.on(event, async (p: unknown) => {
        try {
            if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('Invalid payload')
            await handler(p as Record<string, unknown>)
        } catch (e) {
            console.error(event, e)
            socket.emit('seat-error', { event, message: 'Invalid request' })
        }
    })
}

export function setupSeatSocket(io: SocketIOServer) {
    activeIO = io

    io.use(async (socket, next) => {
        try {
            const token = socket.handshake.auth?.token
            if (typeof token !== 'string' || !token) throw new Error('Missing token')
            const payload = await verifyAccessToken(token)
            if (!payload.exp || payload.exp * 1000 <= Date.now()) throw new Error('Expired token')
            socket.data.userId = payload.id
            socket.data.expiresAt = payload.exp * 1000
            next()
        } catch (e) {
            next(new Error('Unauthorized'))
        }
    })

    io.on('connection', (socket: Socket) => {
        const userId = socket.data.userId as number
        const expiresAt = socket.data.expiresAt as number
        socket.join(`user-${userId}`)

        let expiryTimer: ReturnType<typeof setTimeout> | null = null
        const scheduleExpiry = () => {
            const remaining = expiresAt - Date.now()
            if (remaining <= 0) {
                // Keep seat locks while the client refreshes its token and reconnects.
                socket.data.expired = true
                socket.disconnect(true)
                return
            }
            expiryTimer = setTimeout(scheduleExpiry, Math.min(remaining, MAX_TIMEOUT))
        }
        scheduleExpiry()

        on(socket, 'join-showtime', async (p) => {
            const showtimeId = showtimeIdOf(p.showtimeId)
            const { showtime, error } = await findBookableShowtime(showtimeId)
            if (!showtime) {
                socket.emit('showtime-error', { error })
                return
            }
            const room = roomOf(showtime.id)
            socket.join(room)
            socket.data.showtimeId = showtime.id
            socket.emit('initial-locked-seats', seatService.getLockedSeats(String(showtime.id), String(userId)))
        })

        on(socket, 'lock-seat', async (p) => {
            const showtimeId = showtimeIdOf(p.showtimeId)
            const seat = seatOf(p.seat)
            const { showtime, error } = await findBookableShowtime(showtimeId)
            if (!showtime) {
                socket.emit('lock-failed', { seat, error })
                return
            }
            const id = String(showtime.id)
            const room = roomOf(id)
            const result = seatService.lockSeat(id, seat, String(userId), (expiredSeat) => {
                io.to(room).emit('seat-unlocked', { seat: expiredSeat })
            })
            if (result.success) {
                // Send to everyone else; the sender already knows it selected the seat.
                socket.to(room).emit('seat-locked', { seat })
                socket.emit('lock-success', { seat })
            } else {
                socket.emit('lock-failed', { seat, error: result.error })
            }
        })

        on(socket, 'unlock-seat', async (p) => {
            const showtimeId = showtimeIdOf(p.showtimeId)
            const seat = seatOf(p.seat)
            const id = String(showtimeId)
            const result = seatService.unlockSeat(id, seat, String(userId))
            if (result.success) {
                io.to(roomOf(id)).emit('seat-unlocked', { seat })
                socket.emit('unlock-success', { seat })
            } else {
                socket.emit('unlock-failed', { seat, error: result.error })
            }
        })

        on(socket, 'confirm-booking', async (p) => {
            const showtimeId = showtimeIdOf(p.showtimeId)
            const seats = seatsOf(p.seats)
            const { showtime, error } = await findBookableShowtime(showtimeId)
            if (!showtime) {
                socket.emit('booking-failed', { error })
                return
            }
            const id = String(showtime.id)
            const result = seatService.confirmBooking(id, seats, String(userId))
            if (result.success) {
                seats.forEach((seat) => {
                    io.to(roomOf(id)).emit('seat-booked', { seat })
                })
                socket.emit('booking-confirmed', { seats })
            } else {
                socket.emit('booking-failed', {
                    error: 'Failed to confirm booking. Some seats may no longer be available.'
                })
            }
        })

        on(socket, 'leave-showtime', async (p) => {
            const showtimeId = showtimeIdOf(p.showtimeId)
            const id = String(showtimeId)
            const unlockedSeats = seatService.unlockAllUserSeats(id, String(userId))
            unlockedSeats.forEach(seat => {
                io.to(roomOf(id)).emit('seat-unlocked', { seat })
            })
            socket.leave(roomOf(id))
        })

        socket.on('disconnect', () => {
            if (expiryTimer) clearTimeout(expiryTimer)
            if (socket.data.expired) return
            const { showtimeId } = socket.data
            if (showtimeId) {
                const unlockedSeats = seatService.unlockAllUserSeats(String(showtimeId), String(userId))
                unlockedSeats.forEach(seat => {
                    io.to(roomOf(showtimeId)).emit('seat-unlocked', { seat })
                })
            }
        })
    })
}
