import { describe, it, expect } from 'vitest'

import { api, signupUser, getLoginCookie } from './helpers.js'
import { dbService } from '../services/db.service.js'

describe('POST /api/auth/signup', () => {
	it('creates the user, logs them in with an httpOnly cookie, and never returns the password', async () => {
		const res = await api()
			.post('/api/auth/signup')
			.send({ username: 'alice', password: 'secret123', fullname: 'Alice' })

		expect(res.status).toBe(200)
		expect(res.body).toMatchObject({ fullname: 'Alice' })
		expect(res.body._id).toMatch(/^[0-9a-f]{24}$/)
		expect(res.body).not.toHaveProperty('password')

		const setCookie = res.headers['set-cookie'].find(c => c.startsWith('loginToken='))
		expect(setCookie).toMatch(/HttpOnly/i)
		expect(setCookie).toMatch(/Secure/i)
		expect(setCookie).toMatch(/SameSite=Strict/i)
	})

	it('accepts an empty imgUrl (as the signup form sends) and generates an avatar', async () => {
		const res = await api()
			.post('/api/auth/signup')
			.send({ username: 'noimg', password: 'secret123', fullname: 'No Img', imgUrl: '' })

		expect(res.status).toBe(200)
		expect(res.body.imgUrl).toMatch(/^https?:\/\//)
	})

	it('still rejects an imgUrl that is not a URL', async () => {
		const res = await api()
			.post('/api/auth/signup')
			.send({ username: 'badimg', password: 'secret123', fullname: 'Bad Img', imgUrl: 'not a url' })

		expect(res.status).toBe(400)
		expect(res.body.details).toEqual([{ path: 'body.imgUrl', message: 'Invalid URL' }])
	})

	it('stores a bcrypt hash, not the plain password', async () => {
		await signupUser({ username: 'hashme', password: 'secret123' })
		const users = await dbService.getCollection('user')
		const saved = await users.findOne({ username: 'hashme' })
		expect(saved.password).not.toBe('secret123')
		expect(saved.password).toMatch(/^\$2[aby]\$/)
	})

	it('ignores isAdmin in the body - users cannot sign themselves up as admin', async () => {
		const res = await api()
			.post('/api/auth/signup')
			.send({ username: 'mallory', password: 'secret123', fullname: 'Mallory', isAdmin: true })

		expect(res.status).toBe(200)
		expect(res.body.isAdmin).toBe(false)
		const users = await dbService.getCollection('user')
		expect((await users.findOne({ username: 'mallory' })).isAdmin).toBe(false)
	})

	it('rejects missing or invalid fields with 400 and says which ones', async () => {
		const res = await api()
			.post('/api/auth/signup')
			.send({ username: 'bo', password: '123' })

		expect(res.status).toBe(400)
		expect(res.body.err).toBe('Invalid request')
		const paths = res.body.details.map(d => d.path)
		expect(paths).toEqual(expect.arrayContaining(['body.username', 'body.password', 'body.fullname']))
	})

	it('rejects non-string credentials (e.g. a Mongo operator object)', async () => {
		const res = await api()
			.post('/api/auth/signup')
			.send({ username: { $gt: '' }, password: 'secret123', fullname: 'X' })
		expect(res.status).toBe(400)
	})

	it('answers 409 when the username is taken', async () => {
		await signupUser({ username: 'taken' })
		const res = await api()
			.post('/api/auth/signup')
			.send({ username: 'taken', password: 'secret123', fullname: 'Someone Else' })
		expect(res.status).toBe(409)
		expect(res.body.err).toBe('Username already taken')
	})
})

describe('POST /api/auth/login', () => {
	it('logs in with the right password and the cookie authenticates later requests', async () => {
		await signupUser({ username: 'bob', password: 'secret123' })

		const res = await api().post('/api/auth/login').send({ username: 'bob', password: 'secret123' })
		expect(res.status).toBe(200)
		expect(res.body).not.toHaveProperty('password')

		const cookie = getLoginCookie(res)
		expect(cookie).toBeTruthy()
		const boards = await api().get('/api/board').set('Cookie', cookie)
		expect(boards.status).toBe(200)
	})

	it('answers 401 with the same message for a wrong password and an unknown user', async () => {
		await signupUser({ username: 'carol', password: 'secret123' })

		const wrongPass = await api().post('/api/auth/login').send({ username: 'carol', password: 'nope-nope' })
		const noUser = await api().post('/api/auth/login').send({ username: 'nobody', password: 'secret123' })

		expect(wrongPass.status).toBe(401)
		expect(noUser.status).toBe(401)
		expect(wrongPass.body.err).toBe(noUser.body.err)
		expect(getLoginCookie(wrongPass)).toBeNull()
	})

	it('answers 400 for a malformed body instead of querying Mongo with it', async () => {
		const res = await api().post('/api/auth/login').send({ username: { $ne: null }, password: { $ne: null } })
		expect(res.status).toBe(400)
	})
})

describe('POST /api/auth/logout', () => {
	it('clears the login cookie', async () => {
		const res = await api().post('/api/auth/logout')
		expect(res.status).toBe(200)
		const cleared = res.headers['set-cookie'].find(c => c.startsWith('loginToken='))
		expect(cleared).toMatch(/loginToken=;/)
		expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/)
	})
})

describe('authentication on protected routes', () => {
	it('answers 401 without a cookie', async () => {
		const res = await api().get('/api/board')
		expect(res.status).toBe(401)
		expect(res.body).toEqual({ err: 'Not Authenticated' })
	})

	it('answers 401 for a tampered cookie', async () => {
		const { cookie } = await signupUser()
		const tampered = cookie.slice(0, -4) + (cookie.endsWith('aaaa') ? 'bbbb' : 'aaaa')
		const res = await api().get('/api/board').set('Cookie', tampered)
		expect(res.status).toBe(401)
	})

	it('answers 401 for a forged plain-JSON cookie', async () => {
		const forged = encodeURIComponent(JSON.stringify({ _id: '000000000000000000000000', isAdmin: true }))
		const res = await api().get('/api/user').set('Cookie', `loginToken=${forged}`)
		expect(res.status).toBe(401)
	})
})

describe('login rate limiting', () => {
	it('blocks an IP after 10 failed attempts', async () => {
		await signupUser({ username: 'dave', password: 'secret123' })

		// Earlier failed logins in this file count too, so just go until it trips
		let res
		for (let i = 0; i < 11; i++) {
			res = await api().post('/api/auth/login').send({ username: 'dave', password: 'wrong-password' })
			if (res.status === 429) break
		}
		expect(res.status).toBe(429)

		// Even the right password is refused until the window passes
		const blocked = await api().post('/api/auth/login').send({ username: 'dave', password: 'secret123' })
		expect(blocked.status).toBe(429)
	})
})
