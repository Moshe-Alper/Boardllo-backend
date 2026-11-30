import { MongoClient } from 'mongodb'

import { config } from '../config/index.js'
import { logger } from './logger.service.js'

export const dbService = { getCollection, close }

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
			.then(client => {
				gClient = client
				return client.db(config.dbName)
			})
			.catch(err => {
				gDbPromise = null // let the next request retry
				logger.error('Cannot Connect to DB', err)
				throw err
			})
	}
	return gDbPromise
}
