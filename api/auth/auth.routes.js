import express from 'express'
import rateLimit from 'express-rate-limit'

import { login, signup, logout } from './auth.controller.js'

const router = express.Router()

const loginLimiter = rateLimit({
	windowMs: 15 * 60 * 1000, // 15 minutes
	limit: 10, // max attempts per IP per window
	skipSuccessfulRequests: true, // only failed logins count
	standardHeaders: 'draft-7',
	legacyHeaders: false,
	message: { err: 'Too many login attempts, please try again later' },
})

router.post('/login', loginLimiter, login)
router.post('/signup', signup)
router.post('/logout', logout)

export const authRoutes = router