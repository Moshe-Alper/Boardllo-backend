import { describe, it, expect } from 'vitest'

import { api } from './helpers.js'
import { dbService } from '../services/db.service.js'

describe('database indexes', () => {
	it('creates the user and board indexes on connect', async () => {
		const users = await dbService.getCollection('user')
		const boards = await dbService.getCollection('board')

		const userIndexes = await users.indexes()
		expect(userIndexes).toContainEqual(expect.objectContaining({ name: 'username_unique', unique: true, key: { username: 1 } }))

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
})
