// Authentication service that talks to the backend (Elysia)
const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000'

async function readJson(res) {
    try {
        return await res.json()
    } catch {
        return null
    }
}

async function parseResponse(res, fallbackMessage) {
    const data = await readJson(res)
    if (!res.ok) {
        throw new Error(data?.message || fallbackMessage)
    }
    return data
}

class AuthService {
    constructor() {
        this.BASE_URL = API_URL
        this.currentUser = this.loadUser()
    }

    loadUser() {
        const userStr = localStorage.getItem('currentUser')
        return userStr ? JSON.parse(userStr) : null
    }

    saveUser(user) {
        localStorage.setItem('currentUser', JSON.stringify(user))
        this.currentUser = user
        // Dispatch custom event to notify components of auth change
        window.dispatchEvent(new CustomEvent('auth-change'))
    }

    setTokens({ accessToken, refreshToken }) {
        if (accessToken) localStorage.setItem('accessToken', accessToken)
        if (refreshToken) localStorage.setItem('refreshToken', refreshToken)
    }

    clearAuth() {
        localStorage.removeItem('currentUser')
        localStorage.removeItem('accessToken')
        localStorage.removeItem('refreshToken')
        this.currentUser = null
        // Dispatch custom event to notify components of auth change
        window.dispatchEvent(new CustomEvent('auth-change'))
    }

    getAccessToken() {
        return localStorage.getItem('accessToken')
    }

    getRefreshToken() {
        return localStorage.getItem('refreshToken')
    }

    async register(userData) {
        const res = await fetch(`${this.BASE_URL}/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(userData)
        })
        const data = await parseResponse(res, 'Registration failed')

        this.setTokens({ accessToken: data.accessToken, refreshToken: data.refreshToken })
        this.saveUser(data.user)
        return data.user
    }

    async login(usernameOrEmail, password) {
        const res = await fetch(`${this.BASE_URL}/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ usernameOrEmail, password })
        })
        const data = await parseResponse(res, 'Login failed')

        this.setTokens({ accessToken: data.accessToken, refreshToken: data.refreshToken })
        this.saveUser(data.user)
        return data.user
    }

    // Google login: sends the Google ID token credential; the server verifies it.
    async googleLogin(credential) {
        const res = await fetch(`${this.BASE_URL}/auth/google`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ credential })
        })
        const data = await parseResponse(res, 'Google login failed')

        this.setTokens({ accessToken: data.accessToken, refreshToken: data.refreshToken })
        this.saveUser(data.user)
        return data.user
    }

    async refreshAccessToken() {
        const refreshToken = this.getRefreshToken()
        if (!refreshToken) throw new Error('No refresh token')
        const res = await fetch(`${this.BASE_URL}/auth/refresh`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken })
        })
        if (!res.ok) {
            // clear auth on invalid refresh
            this.clearAuth()
            const data = await readJson(res)
            throw new Error(data?.message || 'Could not refresh token')
        }
        const data = await parseResponse(res, 'Could not refresh token')
        localStorage.setItem('accessToken', data.accessToken)
        return data.accessToken
    }

    async logout() {
        const refreshToken = this.getRefreshToken()
        try {
            await fetch(`${this.BASE_URL}/auth/logout`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ refreshToken })
            })
        } catch (e) {
            // ignore errors on logout
        }
        this.clearAuth()
    }

    isAuthenticated() {
        return !!this.currentUser
    }

    isAdmin() {
        return this.currentUser && this.currentUser.role === 'admin'
    }

    getCurrentUser() {
        // Always read fresh from localStorage to ensure latest state
        this.currentUser = this.loadUser()
        return this.currentUser
    }
}

export default new AuthService()
