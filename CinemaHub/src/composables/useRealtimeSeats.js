/**
 * Real-time seat synchronisation over Socket.IO.
 * Connects to the API server with the access token; user identity comes from the token.
 */

import { ref, onMounted, onUnmounted } from 'vue'
import { io } from 'socket.io-client'
import authService from '../services/authService'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000'

export function useRealtimeSeats(showtimeId) {
    const socket = ref(null)
    const lockedSeats = ref(new Set()) // Seats locked by OTHER users
    const isConnected = ref(false)
    const connectionError = ref(null)
    let refreshedOnce = false
    const pendingLocks = new Map() // seat -> { promise, resolve, timer }

    const connect = () => {
        try {
            const s = io(API_URL, {
                transports: ['websocket'],
                auth: { token: authService.getAccessToken() },
                reconnection: true,
                reconnectionAttempts: 5,
                reconnectionDelay: 1000,
            })
            socket.value = s

            const refreshAndReconnect = async () => {
                if (refreshedOnce) return
                refreshedOnce = true
                try {
                    const token = await authService.refreshAccessToken()
                    if (socket.value === s) {
                        s.auth = { token }
                        s.connect()
                    }
                } catch (e) {
                    connectionError.value = 'Session expired. Please sign in again.'
                }
            }

            s.on('connect', () => {
                isConnected.value = true
                connectionError.value = null
                refreshedOnce = false
                s.emit('join-showtime', { showtimeId })
            })

            s.on('initial-locked-seats', (seats) => {
                lockedSeats.value = new Set(seats)
            })

            s.on('showtime-error', ({ error }) => {
                connectionError.value = error
            })

            // Sent only to other sockets in the room
            s.on('seat-locked', ({ seat }) => {
                lockedSeats.value.add(seat)
            })

            s.on('seat-unlocked', ({ seat }) => {
                lockedSeats.value.delete(seat)
            })

            const settleLock = (seat, success) => {
                const pending = pendingLocks.get(seat)
                if (!pending) return
                clearTimeout(pending.timer)
                pendingLocks.delete(seat)
                pending.resolve(success)
            }
            s.on('lock-success', ({ seat }) => settleLock(seat, true))
            s.on('lock-failed', ({ seat }) => settleLock(seat, false))

            // Keep it locked - it's now occupied
            s.on('seat-booked', () => {})

            s.on('connect_error', (error) => {
                isConnected.value = false
                connectionError.value = error.message
                // Access token expired: refresh once, then reconnect with the new token
                if (error.message === 'Unauthorized') refreshAndReconnect()
            })

            s.on('disconnect', (reason) => {
                isConnected.value = false
                // Server-initiated disconnects (token expiry, logout) do not auto-reconnect.
                if (reason === 'io server disconnect') refreshAndReconnect()
            })
        } catch (error) {
            connectionError.value = error.message
        }
    }

    const cancelPendingLocks = () => {
        const entries = [...pendingLocks.entries()]
        for (const [seat, pending] of entries) {
            clearTimeout(pending.timer)
            pendingLocks.delete(seat)
            pending.resolve('cancelled')
            if (socket.value) socket.value.emit('unlock-seat', { showtimeId, seat })
        }
    }

    // Resolves true/false after server confirmation, or 'cancelled' when cleared/unmounted.
    const lockSeat = (seat) => {
        const existing = pendingLocks.get(seat)
        if (existing) return existing.promise
        if (!socket.value || !isConnected.value || lockedSeats.value.has(seat)) {
            return Promise.resolve(false)
        }
        let resolve
        const promise = new Promise(r => { resolve = r })
        const timer = setTimeout(() => {
            pendingLocks.delete(seat)
            resolve(false)
        }, 5000)
        pendingLocks.set(seat, { promise, resolve, timer })
        socket.value.emit('lock-seat', { showtimeId, seat })
        return promise
    }

    const unlockSeat = (seat) => {
        if (!socket.value || !isConnected.value) {
            return
        }
        socket.value.emit('unlock-seat', { showtimeId, seat })
    }

    const unlockSeats = (seats) => {
        cancelPendingLocks()
        seats.forEach(seat => unlockSeat(seat))
    }

    const isSeatLockedByOthers = (seat) => {
        return lockedSeats.value.has(seat)
    }

    const confirmBooking = (seats) => {
        if (!socket.value || !isConnected.value) {
            return
        }
        socket.value.emit('confirm-booking', { showtimeId, seats })
    }

    const disconnect = () => {
        cancelPendingLocks()
        if (socket.value) {
            socket.value.emit('leave-showtime', { showtimeId })
            socket.value.disconnect()
            socket.value = null
        }
        isConnected.value = false
        lockedSeats.value.clear()
    }

    onMounted(() => {
        connect()
    })

    onUnmounted(() => {
        disconnect()
    })

    return {
        isConnected,
        connectionError,
        lockedSeats,
        lockSeat,
        unlockSeat,
        unlockSeats,
        isSeatLockedByOthers,
        confirmBooking,
        connect,
        disconnect
    }
}
