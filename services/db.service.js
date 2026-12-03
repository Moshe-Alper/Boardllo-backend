import { MongoClient } from 'mongodb'

import { config } from '../config/index.js'
import { logger } from './logger.service.js'

export const dbService = { getCollection, close }

// Created once per connection (creating an existing index is a no-op).
// - user.username is unique: two signups racing for the same name can't both succeed
// - board owner / members: the boards list filters on them for every request
// - board groups.tasks.id: socket access checks look a board up by task id
const INDEXES = [
	{ collection: 'user', key: { username: 1 }, options: { unique: true, name: 'username_unique' } },
	{ collection: 'board', key: { 'owner._id': 1 }, options: { name: 'owner_id' } },
	{ collection: 'board', key: { 'members._id': 1 }, options: { name: 'members_id' } },
	{ collection: 'board', key: { 'groups.tasks.id': 1 }, options: { name: 'task_id' } },
]

// One shared connection. Cache the promise (not the result) so concurrent
// first requests don't each open their own client.
let gClient = null
let gDbPromise = null

async function getCollection(collectionName) {
	try {
		const db = await _connect()
		return db.collection(collectionName)
	} catch (err) {
		logger.error('Failed to get Mongo collection', err)
		throw err
	}
}

async function close() {
	if (!gClient) return
	const client = gClient
	gClient = null
	gDbPromise = null
	await client.close()
	logger.info('MongoDB connection closed')
}

function _connect() {
	if (!gDbPromise) {
		gDbPromise = MongoClient.connect(config.dbURL)
			.then(async client => {
				gClient = client
				const db = client.db(config.dbName)
				await _ensureIndexes(db)
				return db
			})
			.catch(err => {
				gDbPromise = null // let the next request retry
				logger.error('Cannot Connect to DB', err)
				throw err
			})
	}
	return gDbPromise
}

// A failed index (e.g. the unique one, if the DB already holds duplicate
// usernames) is logged but doesn't stop the app from serving requests
async function _ensureIndexes(db) {
	for (const { collection, key, options } of INDEXES) {
		try {
			await db.collection(collection).createIndex(key, options)
		} catch (err) {
			logger.error(`Cannot create index ${options.name} on ${collection}`, err)
		}
	}
}
