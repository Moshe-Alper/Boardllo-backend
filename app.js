import path from 'path'
import cors from 'cors'
import express from 'express'
import cookieParser from 'cookie-parser'

import { authRoutes } from './api/auth/auth.routes.js'
import { userRoutes } from './api/user/user.routes.js'
import { boardRoutes } from './api/board/board.routes.js'
import { allowedOrigins } from './config/index.js'

import { setupAsyncLocalStorage } from './middlewares/setupAls.middleware.js'
import { apiNotFound, errorHandler } from './middlewares/error.middleware.js'

// The Express app, without an HTTP server or sockets attached.
// server.js listens with it; tests drive it directly with Supertest.
export const app = express()

app.use(cookieParser())
app.use(express.json({ limit: '1mb' }))

// Same list as socket.io (see socket.service.js)
app.use(cors({ origin: allowedOrigins, credentials: true }))

if (process.env.NODE_ENV === 'production') {
    // Behind one reverse proxy (e.g. Render/Heroku/nginx): use X-Forwarded-For
    // so req.ip (and the login rate limiter) sees the real client IP
    app.set('trust proxy', 1)
    app.use(express.static(path.resolve('public')))
} else {
    app.use(express.static('public'))
}
app.all('*', setupAsyncLocalStorage)

app.use('/api/auth', authRoutes)
app.use('/api/user', userRoutes)
app.use('/api/board', boardRoutes)
app.use('/api', apiNotFound)

// Make every other unhandled route serve index.html,
// so the React router can take it from there
app.get('/**', (req, res) => {
    res.sendFile(path.resolve('public/index.html'))
})

app.use(errorHandler)
