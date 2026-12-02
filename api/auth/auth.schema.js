import { z } from 'zod'

import { text } from '../../services/schemas.js'

// Login only checks shape - existing accounts may predate the signup rules below
export const loginBody = z.object({
	username: z.string().min(1).max(100),
	password: z.string().min(1).max(200),
})

export const signupBody = z.object({
	username: z.string().trim()
		.min(3, 'Username must be at least 3 characters')
		.max(50, 'Username is too long'),
	// bcrypt only uses the first 72 bytes of a password
	password: z.string()
		.min(6, 'Password must be at least 6 characters')
		.max(72, 'Password is too long'),
	fullname: text(100, 'Full name'),
	// The signup form sends '' when no picture was picked: treat it as none,
	// so the server generates an avatar (see auth.service.js)
	imgUrl: z.union([z.literal(''), z.string().url().max(2000)])
		.optional()
		.transform(url => url || undefined),
})
