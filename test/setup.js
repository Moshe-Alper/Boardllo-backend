import { afterAll, beforeEach } from 'vitest'
import { MongoMemoryServer } from 'mongodb-memory-server'

// Each test file gets its own throwaway MongoDB (see config/test.js)
const mongod = await MongoMemoryServer.create()
process.env.TEST_DB_URL = mongod.getUri()

const { dbService } = await import('../services/db.service.js')

beforeEach(async () => {
	for (const name of ['user', 'board', 'review']) {
		const collection = await dbService.getCollection(name)
		await collection.deleteMany({})
	}
})

afterAll(async () => {
	await dbService.close()
	await mongod.stop()
})
