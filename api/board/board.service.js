import { ObjectId } from 'mongodb'

import { logger } from '../../services/logger.service.js'
import { makeId } from '../../services/util.service.js'
import { dbService } from '../../services/db.service.js'
import { asyncLocalStorage } from '../../services/als.service.js'

const PAGE_SIZE = 3

export const boardService = {
	remove,
	query,
	getById,
	add,
	update,
	addBoardMsg,
	removeBoardMsg,
	isBoardMember,
	isBoardOwner,
	getAccessInfo,
	getAccessInfoByTaskId,
}

async function query(filterBy = { txt: '' }, loggedinUser = null) {
	try {
        const criteria = _buildCriteria(filterBy, loggedinUser)
        const sort = _buildSort(filterBy)

		const collection = await dbService.getCollection('board')
		var boardCursor = await collection.find(criteria, { sort })

		if (filterBy.pageIdx !== undefined) {
			boardCursor.skip(filterBy.pageIdx * PAGE_SIZE).limit(PAGE_SIZE)
		}

		const boards = boardCursor.toArray()
		return boards
	} catch (err) {
		logger.error('cannot find boards', err)
		throw err
	}
}

async function getById(boardId) {
	try {
        const criteria = { _id: ObjectId.createFromHexString(boardId) }

		const collection = await dbService.getCollection('board')
		const board = await collection.findOne(criteria)
		if (!board) return null

		board.createdAt = board._id.getTimestamp()
		return board
	} catch (err) {
		logger.error(`while finding board ${boardId}`, err)
		throw err
	}
}

async function remove(boardId) {
    const { loggedinUser } = asyncLocalStorage.getStore()
    const { _id: ownerId, isAdmin } = loggedinUser

	try {
        const criteria = { 
            _id: ObjectId.createFromHexString(boardId), 
        }
        if(!isAdmin) criteria['owner._id'] = ownerId
        
		const collection = await dbService.getCollection('board')
		const res = await collection.deleteOne(criteria)

        if(res.deletedCount === 0) throw('Not your board')
		return boardId
	} catch (err) {
		logger.error(`cannot remove board ${boardId}`, err)
		throw err
	}
}

async function add(board) {
	try {
		const collection = await dbService.getCollection('board')
		await collection.insertOne(board)

		return board
	} catch (err) {
		logger.error('cannot insert board', err)
		throw err
	}
}

async function update(board) {
    try {
        const criteria = { _id: ObjectId.createFromHexString(board._id) }
		const boardToSave = {
            title: board.title,
            groups: board.groups || [],
            isStarred: board.isStarred,
            archivedAt: board.archivedAt,
            members: board.members,
            msgs: board.msgs
        }

		const collection = await dbService.getCollection('board')
		await collection.updateOne(criteria, { $set: boardToSave })

		return board
	} catch (err) {
		logger.error(`cannot update board ${board._id}`, err)
		throw err
	}
}

async function addBoardMsg(boardId, msg) {
	try {
        const criteria = { _id: ObjectId.createFromHexString(boardId) }
        msg.id = makeId()
        
		const collection = await dbService.getCollection('board')
		await collection.updateOne(criteria, { $push: { msgs: msg } })

		return msg
	} catch (err) {
		logger.error(`cannot add board msg ${boardId}`, err)
		throw err
	}
}

async function removeBoardMsg(boardId, msgId) {
	try {
        const criteria = { _id: ObjectId.createFromHexString(boardId) }

		const collection = await dbService.getCollection('board')
		await collection.updateOne(criteria, { $pull: { msgs: { id: msgId }}})
        
		return msgId
	} catch (err) {
		logger.error(`cannot add board msg ${boardId}`, err)
		throw err
	}
}

// Minimal board doc (owner + members) for an access check
async function getAccessInfo(boardId) {
	if (!_isHexId(boardId)) return null
	const collection = await dbService.getCollection('board')
	return collection.findOne(
		{ _id: ObjectId.createFromHexString(boardId) },
		{ projection: { owner: 1, members: 1 } }
	)
}

// Finds the board that contains a task, for access checks on task-level events
async function getAccessInfoByTaskId(taskId) {
	if (!taskId) return null
	const collection = await dbService.getCollection('board')
	return collection.findOne(
		{ 'groups.tasks.id': String(taskId) },
		{ projection: { owner: 1, members: 1 } }
	)
}

function isBoardOwner(board, user) {
	if (!board || !user?._id) return false
	if (user.isAdmin) return true
	return _idStr(board.owner?._id) === _idStr(user._id)
}

function isBoardMember(board, user) {
	if (!board || !user?._id) return false
	if (isBoardOwner(board, user)) return true
	const userId = _idStr(user._id)
	return (board.members || []).some(member => _idStr(member?._id) === userId)
}

function _isHexId(id) {
	return typeof id === 'string' && /^[0-9a-fA-F]{24}$/.test(id)
}

function _idStr(id) {
	return id == null ? '' : String(id)
}

function _buildCriteria(filterBy, loggedinUser) {
    const criteria = {
        title: { $regex: filterBy.txt, $options: 'i' },
    }

    // Non-admins only see boards they own or are members of.
    // Ids may be stored as strings or ObjectIds, so match both forms.
    if (loggedinUser && !loggedinUser.isAdmin) {
        const userId = String(loggedinUser._id)
        const ids = [userId]
        if (_isHexId(userId)) ids.push(ObjectId.createFromHexString(userId))
        criteria.$or = [
            { 'owner._id': { $in: ids } },
            { 'members._id': { $in: ids } },
        ]
    }

    return criteria
}

function _buildSort(filterBy) {
    if(!filterBy.sortField) return {}
    return { [filterBy.sortField]: filterBy.sortDir }
}