import express from 'express'
import rateLimit from 'express-rate-limit'

import { validate } from '../../middlewares/validate.middleware.js'
import { asyncHandler as h } from '../../services/errors.js'
import { requireAuth } from '../../middlewares/requireAuth.middleware.js'
import { login, signup, logout, getMe } from './auth.controller.js'
import { loginBody, signupBody } from './auth.schema.js'

const router = express.Router()

const loginLimiter = rateLimit({
	windowMs: 15 * 60 * 1000, // 15 minutes
	limit: 10, // max attempts per IP per window
	skipSuccessfulRequests: true, // only failed logins count
	standardHeaders: 'draft-7',
	legacyHeaders: false,
	message: { err: 'Too many login attempts, please try again later' },
})

router.post('/login', loginLimiter, validate({ body: loginBody }), h(login))
router.post('/signup', validate({ body: signupBody }), h(signup))
router.post('/logout', h(logout))
router.get('/me', requireAuth, h(getMe))

export const authRoutes = router
