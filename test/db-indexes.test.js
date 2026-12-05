import { describe, it, expect } from 'vitest'

import { api, signupUser } from './helpers.js'
import { dbService } from '../services/db.service.js'

describe('database indexes', () => {
	it('creates the user and board indexes on connect', async () => {
		const users = await dbService.getCollection('user')
		const boards = await dbService.getCollection('board')

		const userIndexes = await users.indexes()
		const usernameIdx = userIndexes.find(idx => idx.name === 'username_unique_ci')
		expect(usernameIdx).toMatchObject({ unique: true, key: { username: 1 }, collation: { locale: 'en', strength: 2 } })

		const boardIndexNames = (await boards.indexes()).map(idx => idx.name)
		expect(boardIndexNames).toEqual(expect.arrayContaining(['owner_id', 'members_id', 'task_id']))
	})

	it('lets only one of two simultaneous signups take a username', async () => {
		const signup = fullname => api()
			.post('/api/auth/signup')
			.send({ username: 'racer', password: 'secret123', fullname })

		const results = await Promise.all([signup('Racer One'), signup('Racer Two'), signup('Racer Three')])
		const statuses = results.map(res => res.status).sort()

		expect(statuses).toEqual([200, 409, 409])
		for (const res of results.filter(res => res.status === 409)) {
			expect(res.body.err).toBe('Username already taken')
		}
		const users = await dbService.getCollection('user')
		expect(await users.countDocuments({ username: 'racer' })).toBe(1)
	})

	it('drops the old case-sensitive username index from a DB that still has it', async () => {
		const users = await dbService.getCollection('user')
		await users.createIndex({ username: 1 }, { unique: true, name: 'username_unique' })

		// Indexes are ensured on connect: reconnect to run that again
		await dbService.close()
		const reconnected = await dbService.getCollection('user')
		const names = (await reconnected.indexes()).map(idx => idx.name)
		expect(names).toContain('username_unique_ci')
		expect(names).not.toContain('username_unique')
	})
})

describe('usernames ignore case', () => {
	it('refuses a signup whose username differs from an existing one only by case', async () => {
		await signupUser({ username: 'Moshik' })
		const res = await api()
			.post('/api/auth/signup')
			.send({ username: 'moshik', password: 'secret123', fullname: 'Another Moshik' })
		expect(res.status).toBe(409)
		expect(res.body.err).toBe('Username already taken')
	})

	it('logs in with any case, and keeps the username as it was typed at signup', async () => {
		await signupUser({ username: 'MixedCase', password: 'secret123' })

		for (const username of ['MixedCase', 'mixedcase', 'MIXEDCASE']) {
			const res = await api().post('/api/auth/login').send({ username, password: 'secret123' })
			expect(res.status).toBe(200)
		}
		const users = await dbService.getCollection('user')
		expect((await users.findOne({ username: 'MixedCase' }))?.username).toBe('MixedCase')
	})
})
