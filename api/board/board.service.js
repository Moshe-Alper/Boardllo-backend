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
	patchBoard,
	addGroup,
	patchGroup,
	removeGroup,
	moveGroup,
	addTask,
	patchTask,
	removeTask,
	moveTask,
	addTaskComment,
	updateTaskComment,
	removeTaskComment,
	syncMemberProfile,
	addMember,
	removeMember,
	addBoardMsg,
	removeBoardMsg,
	addActivities,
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
		// The activity log is only needed on the board page (getById), not in board lists
		var boardCursor = await collection.find(criteria, { sort, projection: { activities: 0 } })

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

// Returns null (rather than throwing) for a malformed id, same as for a missing board
async function getById(boardId) {
	if (!_isHexId(boardId)) return null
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

        if (res.deletedCount === 0) throw new Error('Board not found or not owned by user')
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

// --- Targeted updates ---------------------------------------------------
// Each function changes only the part of the board it is about, so concurrent
// edits to different groups / tasks / comments don't overwrite each other.
// Callers are responsible for whitelisting `fields` (see board.controller.js).

async function patchBoard(boardId, fields) {
	const collection = await dbService.getCollection('board')
	const res = await collection.updateOne(_boardCriteria(boardId), { $set: fields })
	return res.matchedCount > 0
}

async function addGroup(boardId, group) {
	const collection = await dbService.getCollection('board')
	const res = await collection.updateOne(_boardCriteria(boardId), { $push: { groups: group } })
	return res.matchedCount > 0
}

async function patchGroup(boardId, groupId, fields) {
	const $set = _prefixKeys('groups.$[g].', fields)
	const collection = await dbService.getCollection('board')
	const group = await _updateAndGet(
		collection,
		{ ..._boardCriteria(boardId), 'groups.id': groupId },
		{ $set },
		{ arrayFilters: [{ 'g.id': groupId }] },
		board => board.groups.find(g => g.id === groupId)
	)
	if (!group) return null
	// Callers get the group's own fields - not its (possibly large) task list
	const { tasks, ...groupFields } = group
	return groupFields
}

async function removeGroup(boardId, groupId) {
	const collection = await dbService.getCollection('board')
	const res = await collection.updateOne(
		{ ..._boardCriteria(boardId), 'groups.id': groupId },
		{ $pull: { groups: { id: groupId } } }
	)
	return res.modifiedCount > 0
}

// Moves a group to `toIndex` in one atomic update (no read-modify-write),
// so a task edited inside that group at the same moment is not lost
async function moveGroup(boardId, groupId, toIndex) {
	const id = { $literal: groupId }
	const pipeline = [
		{
			$set: {
				__item: { $arrayElemAt: [{ $filter: { input: '$groups', cond: { $eq: ['$$this.id', id] } } }, 0] },
				__rest: { $filter: { input: '$groups', cond: { $ne: ['$$this.id', id] } } },
			},
		},
		{ $set: { groups: _insertAt('$__rest', '$__item', toIndex) } },
		{ $unset: ['__item', '__rest'] },
	]
	const collection = await dbService.getCollection('board')
	const res = await collection.updateOne({ ..._boardCriteria(boardId), 'groups.id': groupId }, pipeline)
	return res.matchedCount > 0
}

async function addTask(boardId, groupId, task) {
	const collection = await dbService.getCollection('board')
	const res = await collection.updateOne(
		{ ..._boardCriteria(boardId), 'groups.id': groupId },
		{ $push: { 'groups.$.tasks': task } }
	)
	return res.matchedCount > 0
}

// Sets only the given task fields; returns the whole task after the update
async function patchTask(boardId, groupId, taskId, fields) {
	const $set = _prefixKeys('groups.$[g].tasks.$[t].', fields)
	return _updateTask(boardId, groupId, taskId, { $set })
}

async function removeTask(boardId, groupId, taskId) {
	const collection = await dbService.getCollection('board')
	const res = await collection.updateOne(
		{ ..._boardCriteria(boardId), groups: { $elemMatch: { id: groupId, 'tasks.id': taskId } } },
		{ $pull: { 'groups.$.tasks': { id: taskId } } }
	)
	return res.modifiedCount > 0
}

// Moves a task (within or across groups) to `toIndex` in `toGroupId`,
// in one atomic pipeline update
async function moveTask(boardId, taskId, toGroupId, toIndex) {
	const tid = { $literal: taskId }
	const gid = { $literal: toGroupId }
	const allTasks = {
		$reduce: {
			input: '$groups',
			initialValue: [],
			in: { $concatArrays: ['$$value', { $ifNull: ['$$this.tasks', []] }] },
		},
	}
	const pipeline = [
		{ $set: { __item: { $arrayElemAt: [{ $filter: { input: allTasks, cond: { $eq: ['$$this.id', tid] } } }, 0] } } },
		{
			$set: {
				groups: {
					$map: {
						input: '$groups',
						as: 'g',
						in: {
							$let: {
								vars: {
									rest: {
										$filter: {
											input: { $ifNull: ['$$g.tasks', []] },
											as: 't',
											cond: { $ne: ['$$t.id', tid] },
										},
									},
								},
								in: {
									$mergeObjects: [
										'$$g',
										{
											tasks: {
												$cond: [
													{ $eq: ['$$g.id', gid] },
													_insertAt('$$rest', '$__item', toIndex),
													'$$rest',
												],
											},
										},
									],
								},
							},
						},
					},
				},
			},
		},
		{ $unset: '__item' },
	]
	const collection = await dbService.getCollection('board')
	const res = await collection.updateOne(
		{ ..._boardCriteria(boardId), 'groups.tasks.id': taskId, 'groups.id': toGroupId },
		pipeline
	)
	return res.matchedCount > 0
}

// Newest comment first, matching how the task details list shows them
async function addTaskComment(boardId, groupId, taskId, comment) {
	return _updateTask(boardId, groupId, taskId, {
		$push: { 'groups.$[g].tasks.$[t].comments': { $each: [comment], $position: 0 } },
	})
}

async function updateTaskComment(boardId, groupId, taskId, commentId, txt) {
	return _updateTask(
		boardId,
		groupId,
		taskId,
		{
			$set: {
				'groups.$[g].tasks.$[t].comments.$[c].txt': txt,
				'groups.$[g].tasks.$[t].comments.$[c].updatedAt': Date.now(),
			},
		},
		[{ 'c.id': commentId }]
	)
}

async function removeTaskComment(boardId, groupId, taskId, commentId) {
	return _updateTask(boardId, groupId, taskId, {
		$pull: { 'groups.$[g].tasks.$[t].comments': { id: commentId } },
	})
}

// Boards keep a copy of each member's profile (owner / members).
// Keep those copies in sync when the user changes their own profile.
async function syncMemberProfile(userId, fields) {
	const ids = _idVariants(userId)
	const collection = await dbService.getCollection('board')
	const memberSet = _prefixKeys('members.$[m].', fields)
	const ownerSet = _prefixKeys('owner.', fields)
	await collection.updateMany(
		{ 'members._id': { $in: ids } },
		{ $set: memberSet },
		{ arrayFilters: [{ 'm._id': { $in: ids } }] }
	)
	await collection.updateMany({ 'owner._id': { $in: ids } }, { $set: ownerSet })
}

// Adds `member` ({ _id, fullname, imgUrl }) unless they are already on the board.
// Resolves to 'added', 'exists' or 'no-board'.
async function addMember(boardId, member) {
	const ids = _idVariants(member._id)
	const collection = await dbService.getCollection('board')
	const res = await collection.updateOne(
		{ ..._boardCriteria(boardId), 'members._id': { $nin: ids } },
		{ $push: { members: member } }
	)
	if (res.modifiedCount > 0) return 'added'
	const exists = await collection.countDocuments(_boardCriteria(boardId), { limit: 1 })
	return exists ? 'exists' : 'no-board'
}

// Resolves to true if the user was a member and has been removed.
// In the same atomic update, also takes them off every task they were
// assigned to or watching (memberIds / watchers).
async function removeMember(boardId, userId) {
	const ids = _idVariants(userId)
	const idStr = String(userId)
	const withoutUser = arr => ({
		$cond: [
			{ $isArray: arr },
			{ $filter: { input: arr, cond: { $ne: ['$$this', idStr] } } },
			'$$REMOVE', // leave a missing field missing
		],
	})
	const pipeline = [
		{
			$set: {
				members: { $filter: { input: '$members', cond: { $not: [{ $in: ['$$this._id', ids] }] } } },
				groups: {
					$map: {
						input: { $ifNull: ['$groups', []] },
						as: 'g',
						in: {
							$mergeObjects: [
								'$$g',
								{
									tasks: {
										$cond: [
											{ $isArray: '$$g.tasks' },
											{
												$map: {
													input: '$$g.tasks',
													as: 't',
													in: {
														$mergeObjects: [
															'$$t',
															{ memberIds: withoutUser('$$t.memberIds'), watchers: withoutUser('$$t.watchers') },
														],
													},
												},
											},
											'$$REMOVE',
										],
									},
								},
							],
						},
					},
				},
			},
		},
	]
	const collection = await dbService.getCollection('board')
	const res = await collection.updateOne({ ..._boardCriteria(boardId), 'members._id': { $in: ids } }, pipeline)
	return res.matchedCount > 0
}

async function _updateTask(boardId, groupId, taskId, update, extraArrayFilters = []) {
	const collection = await dbService.getCollection('board')
	return _updateAndGet(
		collection,
		{ ..._boardCriteria(boardId), groups: { $elemMatch: { id: groupId, 'tasks.id': taskId } } },
		update,
		{ arrayFilters: [{ 'g.id': groupId }, { 't.id': taskId }, ...extraArrayFilters] },
		board => board.groups.find(g => g.id === groupId)?.tasks?.find(t => t.id === taskId)
	)
}

// Runs the update and returns the changed sub-document (or null if nothing matched)
async function _updateAndGet(collection, criteria, update, options, pick) {
	const board = await collection.findOneAndUpdate(criteria, update, {
		...options,
		returnDocument: 'after',
		projection: { groups: 1 },
	})
	if (!board) return null
	return pick(board) || null
}

// Aggregation expression: `arr` with `item` inserted at `idx` (appended if idx >= size)
function _insertAt(arr, item, idx) {
	return {
		$concatArrays: [
			{ $slice: [arr, idx] },
			[item],
			{ $slice: [arr, idx, { $max: [1, { $size: arr }] }] },
		],
	}
}

function _prefixKeys(prefix, fields) {
	return Object.fromEntries(Object.entries(fields).map(([key, val]) => [prefix + key, val]))
}

function _boardCriteria(boardId) {
	return { _id: ObjectId.createFromHexString(boardId) }
}

function _idVariants(id) {
	const str = String(id)
	return _isHexId(str) ? [str, ObjectId.createFromHexString(str)] : [str]
}

// Newest first, keeping only the latest `max` entries
async function addActivities(boardId, activities, max) {
	if (!activities.length) return
	const collection = await dbService.getCollection('board')
	await collection.updateOne(_boardCriteria(boardId), {
		$push: { activities: { $each: [...activities].reverse(), $position: 0, $slice: max } },
	})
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
        // Escape the search text: it's user input, not a regex
        title: { $regex: _escapeRegex(filterBy.txt || ''), $options: 'i' },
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

function _escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
