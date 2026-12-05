import { dbService, USERNAME_COLLATION } from '../../services/db.service.js'
import {logger} from '../../services/logger.service.js'
import {reviewService} from '../review/review.service.js'
import { ObjectId } from 'mongodb'
import { conflict } from '../../services/errors.js'

const DUPLICATE_KEY = 11000

export const userService = {
	add, // Create (Signup)
	getById, // Read (Profile page)
	update, // Update (Edit profile)
	remove, // Delete (remove user)
	query, // List (of users)
	getByUsername, // Used for Login
	getPublicById, // Public fields only (e.g. to add someone to a board)
	search, // Find people by name (public fields only)
}

const PUBLIC_FIELDS = { _id: 1, fullname: 1, imgUrl: 1 }
const SEARCH_LIMIT = 20

async function query(filterBy = {}) {
    const criteria = _buildCriteria(filterBy)
    try {
        const collection = await dbService.getCollection('user')
        var users = await collection.find(criteria).toArray()
        users = users.map(user => {
            delete user.password
            user.createdAt = user._id.getTimestamp()
            // Returning fake fresh data
            // user.createdAt = Date.now() - (1000 * 60 * 60 * 24 * 3) // 3 days ago
            return user
        })
        return users
    } catch (err) {
        logger.error('cannot find users', err)
        throw err
    }
}

// Returns null for a malformed or unknown id
async function getById(userId) {
    if (!_isHexId(userId)) return null
    try {
        var criteria = { _id: ObjectId.createFromHexString(userId) }

        const collection = await dbService.getCollection('user')
        const user = await collection.findOne(criteria, { projection: { password: 0 } })
        if (!user) return null

        criteria = { byUserId: userId }

        user.givenReviews = await reviewService.query(criteria)
        user.givenReviews = user.givenReviews.map(review => {
            delete review.byUser
            return review
        })

        return user
    } catch (err) {
        logger.error(`while finding user by id: ${userId}`, err)
        throw err
    }
}

// { _id, fullname, imgUrl } with _id as a string, or null for a malformed / unknown id
async function getPublicById(userId) {
    if (!_isHexId(userId)) return null
    const collection = await dbService.getCollection('user')
    const user = await collection.findOne({ _id: ObjectId.createFromHexString(userId) }, { projection: PUBLIC_FIELDS })
    return user && _toPublic(user)
}

// Matches the full name only: login usernames stay private
async function search(txt) {
    const escaped = txt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    try {
        const collection = await dbService.getCollection('user')
        const users = await collection
            .find({ fullname: { $regex: escaped, $options: 'i' } }, { projection: PUBLIC_FIELDS })
            .sort({ fullname: 1 })
            .limit(SEARCH_LIMIT)
            .toArray()
        return users.map(_toPublic)
    } catch (err) {
        logger.error('cannot search users', err)
        throw err
    }
}

function _toPublic(user) {
    return { _id: String(user._id), fullname: user.fullname, imgUrl: user.imgUrl }
}

async function getByUsername(username) {
	try {
		const collection = await dbService.getCollection('user')
		// Ignores case, like the unique index: "Moshik" finds the user "moshik"
		const user = await collection.findOne({ username }, { collation: USERNAME_COLLATION })
		return user
	} catch (err) {
		logger.error(`while finding user by username: ${username}`, err)
		throw err
	}
}

// Resolves to true if a user was deleted
async function remove(userId) {
    if (!_isHexId(userId)) return false
    try {
        const criteria = { _id: ObjectId.createFromHexString(userId) }

        const collection = await dbService.getCollection('user')
        const { deletedCount } = await collection.deleteOne(criteria)
        return deletedCount > 0
    } catch (err) {
        logger.error(`cannot remove user ${userId}`, err)
        throw err
    }
}

// Sets only the given profile fields (fullname / imgUrl); returns the saved user
// without the password, or null if there's no such user
async function update(userId, fields) {
    if (!_isHexId(userId)) return null
    try {
        // peek only updatable properties
        const $set = {}
        if (fields.fullname !== undefined) $set.fullname = fields.fullname
        if (fields.imgUrl !== undefined) $set.imgUrl = fields.imgUrl
        if (fields.bio !== undefined) $set.bio = fields.bio

        const collection = await dbService.getCollection('user')
        return await collection.findOneAndUpdate(
            { _id: ObjectId.createFromHexString(userId) },
            { $set },
            { returnDocument: 'after', projection: { password: 0 } }
        )
    } catch (err) {
        logger.error(`cannot update user ${userId}`, err)
        throw err
    }
}

async function add(user) {
	try {
		// peek only updatable fields!
		const userToAdd = {
			username: user.username,
			password: user.password,
			fullname: user.fullname,
			imgUrl: user.imgUrl,
			isAdmin: false,
		}
		const collection = await dbService.getCollection('user')
		await collection.insertOne(userToAdd)
		return userToAdd
	} catch (err) {
		// The unique username index caught a signup that raced another one
		if (err.code === DUPLICATE_KEY) throw conflict('Username already taken')
		logger.error('cannot add user', err)
		throw err
	}
}

function _buildCriteria(filterBy) {
	const criteria = {}
	if (filterBy.txt) {
		// Escape the search text: it's user input, not a regex
		const txt = filterBy.txt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
		const txtCriteria = { $regex: txt, $options: 'i' }
		criteria.$or = [
			{
				username: txtCriteria,
			},
			{
				fullname: txtCriteria,
			},
		]
	}
	if (filterBy.minBalance) {
		criteria.score = { $gte: filterBy.minBalance }
	}
	return criteria
}

function _isHexId(id) {
	return typeof id === 'string' && /^[0-9a-fA-F]{24}$/.test(id)
}
