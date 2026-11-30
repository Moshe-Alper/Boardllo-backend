import { logger } from '../../services/logger.service.js'
import { socketService } from '../../services/socket.service.js'
import { makeId } from '../../services/util.service.js'
import { boardService } from './board.service.js'

// Which fields a client may write at each level. Everything else
// (owner, members, msgs, ids, comment authors...) is set by the server only.
const BOARD_FIELDS = ['title', 'isStarred', 'archivedAt', 'style', 'labels']
const GROUP_FIELDS = ['title', 'archivedAt', 'style', 'isCollapsed']
// Tasks carry many UI fields, so they use a deny-list instead
const PROTECTED_TASK_FIELDS = ['id', 'comments', 'byMember', 'createdAt']
const SAFE_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/ // no '$' or '.' - these become Mongo paths

export async function getBoards(req, res) {
    try {
        const filterBy = {
            txt: req.query.txt || '',
            sortField: req.query.sortField || '',
            sortDir: req.query.sortDir || 1,
            pageIdx: req.query.pageIdx,
        }
        const boards = await boardService.query(filterBy, req.loggedinUser)
        res.json(boards)
    } catch (err) {
        logger.error('Failed to get boards', err)
        res.status(400).send({ err: 'Failed to get boards' })
    }
}

export async function getBoardById(req, res) {
    try {
        // Loaded and access-checked by requireBoardMember
        res.json(req.board)
    } catch (err) {
        logger.error('Failed to get board', err)
        res.status(400).send({ err: 'Failed to get board' })
    }
}

export async function addBoard(req, res) {
    const { loggedinUser, body: board } = req

    try {
		board.title = board.title || 'New Board'
		board.isStarred = board.isStarred || false
		board.archivedAt = board.archivedAt || null
        board.owner = loggedinUser
        board.groups = board.groups || [] 
		board.members = [board.owner] 
		board.msgs = board.msgs || []
        const addedBoard = await boardService.add(board)
        res.json(addedBoard)
    } catch (err) {
        logger.error('Failed to add board', err)
        res.status(400).send({ err: 'Failed to add board' })
    }
}

export async function patchBoard(req, res) {
    const boardId = req.params.id
    const fields = _pick(req.body, BOARD_FIELDS)
    if (!Object.keys(fields).length) return res.status(400).send({ err: 'Nothing to update' })
    if ('title' in fields && !_isNonEmptyString(fields.title)) {
        return res.status(400).send({ err: 'Title cannot be empty' })
    }

    try {
        await boardService.patchBoard(boardId, fields)
        _emit(req, { type: 'board-patch', fields })
        res.json(fields)
    } catch (err) {
        logger.error('Failed to update board', err)
        res.status(400).send({ err: 'Failed to update board' })
    }
}

export async function addGroup(req, res) {
    const boardId = req.params.id
    const group = {
        archivedAt: null,
        style: {},
        isCollapsed: false,
        ..._pick(req.body, GROUP_FIELDS),
        id: makeId(8),
        tasks: [],
    }
    if (!_isNonEmptyString(group.title)) return res.status(400).send({ err: 'Group title cannot be empty' })

    try {
        await boardService.addGroup(boardId, group)
        _emit(req, { type: 'group-add', group })
        res.json(group)
    } catch (err) {
        logger.error('Failed to add group', err)
        res.status(400).send({ err: 'Failed to add group' })
    }
}

export async function patchGroup(req, res) {
    const { id: boardId, groupId } = req.params
    const fields = _pick(req.body, GROUP_FIELDS)
    if (!Object.keys(fields).length) return res.status(400).send({ err: 'Nothing to update' })

    try {
        const group = await boardService.patchGroup(boardId, groupId, fields)
        if (!group) return res.status(404).send({ err: 'Group not found' })
        _emit(req, { type: 'group-patch', groupId, fields })
        res.json(group)
    } catch (err) {
        logger.error('Failed to update group', err)
        res.status(400).send({ err: 'Failed to update group' })
    }
}

export async function removeGroup(req, res) {
    const { id: boardId, groupId } = req.params
    try {
        const isRemoved = await boardService.removeGroup(boardId, groupId)
        if (!isRemoved) return res.status(404).send({ err: 'Group not found' })
        _emit(req, { type: 'group-remove', groupId })
        res.send(groupId)
    } catch (err) {
        logger.error('Failed to remove group', err)
        res.status(400).send({ err: 'Failed to remove group' })
    }
}

export async function moveGroup(req, res) {
    const { id: boardId, groupId } = req.params
    const { toIndex } = req.body
    if (!_isIndex(toIndex)) return res.status(400).send({ err: 'Invalid toIndex' })

    try {
        const isMoved = await boardService.moveGroup(boardId, groupId, toIndex)
        if (!isMoved) return res.status(404).send({ err: 'Group not found' })
        const op = { type: 'group-move', groupId, toIndex }
        _emit(req, op)
        res.json(op)
    } catch (err) {
        logger.error('Failed to move group', err)
        res.status(400).send({ err: 'Failed to move group' })
    }
}

export async function addTask(req, res) {
    const { loggedinUser } = req
    const { id: boardId, groupId } = req.params
    const fields = _pickTaskFields(req.body)
    if (!fields) return res.status(400).send({ err: 'Invalid task fields' })
    if (!_isNonEmptyString(fields.title)) return res.status(400).send({ err: 'Task title cannot be empty' })

    const task = {
        ...fields,
        id: makeId(8),
        comments: [],
        createdAt: Date.now(),
        byMember: _miniUser(loggedinUser),
    }

    try {
        const isAdded = await boardService.addTask(boardId, groupId, task)
        if (!isAdded) return res.status(404).send({ err: 'Group not found' })
        _emit(req, { type: 'task-add', groupId, task })
        res.json(task)
    } catch (err) {
        logger.error('Failed to add task', err)
        res.status(400).send({ err: 'Failed to add task' })
    }
}

export async function patchTask(req, res) {
    const { id: boardId, groupId, taskId } = req.params
    const fields = _pickTaskFields(req.body)
    if (!fields) return res.status(400).send({ err: 'Invalid task fields' })
    if (!Object.keys(fields).length) return res.status(400).send({ err: 'Nothing to update' })
    if ('title' in fields && !_isNonEmptyString(fields.title)) {
        return res.status(400).send({ err: 'Task title cannot be empty' })
    }

    try {
        const task = await boardService.patchTask(boardId, groupId, taskId, fields)
        if (!task) return res.status(404).send({ err: 'Task not found' })
        _emit(req, { type: 'task-update', groupId, task })
        res.json(task)
    } catch (err) {
        logger.error('Failed to update task', err)
        res.status(400).send({ err: 'Failed to update task' })
    }
}

export async function removeTask(req, res) {
    const { id: boardId, groupId, taskId } = req.params
    try {
        const isRemoved = await boardService.removeTask(boardId, groupId, taskId)
        if (!isRemoved) return res.status(404).send({ err: 'Task not found' })
        _emit(req, { type: 'task-remove', groupId, taskId })
        res.send(taskId)
    } catch (err) {
        logger.error('Failed to remove task', err)
        res.status(400).send({ err: 'Failed to remove task' })
    }
}

export async function moveTask(req, res) {
    const { id: boardId, taskId } = req.params
    const { toGroupId, toIndex } = req.body
    if (!_isNonEmptyString(toGroupId) || !_isIndex(toIndex)) {
        return res.status(400).send({ err: 'Invalid move' })
    }

    try {
        const isMoved = await boardService.moveTask(boardId, taskId, toGroupId, toIndex)
        if (!isMoved) return res.status(404).send({ err: 'Task or group not found' })
        const op = { type: 'task-move', taskId, toGroupId, toIndex }
        _emit(req, op)
        res.json(op)
    } catch (err) {
        logger.error('Failed to move task', err)
        res.status(400).send({ err: 'Failed to move task' })
    }
}

export async function addTaskComment(req, res) {
    const { loggedinUser } = req
    const { id: boardId, groupId, taskId } = req.params
    const { txt } = req.body
    if (!_isNonEmptyString(txt)) return res.status(400).send({ err: 'Comment cannot be empty' })

    const comment = {
        id: makeId(8),
        txt: txt.trim(),
        createdAt: Date.now(),
        byMember: _miniUser(loggedinUser),
    }

    try {
        const task = await boardService.addTaskComment(boardId, groupId, taskId, comment)
        if (!task) return res.status(404).send({ err: 'Task not found' })
        _emit(req, { type: 'task-update', groupId, task })
        res.json({ comment, task })
    } catch (err) {
        logger.error('Failed to add comment', err)
        res.status(400).send({ err: 'Failed to add comment' })
    }
}

export async function updateTaskComment(req, res) {
    const { loggedinUser, board } = req
    const { id: boardId, groupId, taskId, commentId } = req.params
    const { txt } = req.body
    if (!_isNonEmptyString(txt)) return res.status(400).send({ err: 'Comment cannot be empty' })

    const comment = _findComment(board, groupId, taskId, commentId)
    if (!comment) return res.status(404).send({ err: 'Comment not found' })
    // Only the author may edit a comment
    if (!_isSameUser(comment.byMember, loggedinUser)) return res.status(403).send({ err: 'Not Authorized' })

    try {
        // Use the stored id as-is: older comments have numeric ids
        const task = await boardService.updateTaskComment(boardId, groupId, taskId, comment.id, txt.trim())
        if (!task) return res.status(404).send({ err: 'Comment not found' })
        _emit(req, { type: 'task-update', groupId, task })
        res.json({ task })
    } catch (err) {
        logger.error('Failed to update comment', err)
        res.status(400).send({ err: 'Failed to update comment' })
    }
}

export async function removeTaskComment(req, res) {
    const { loggedinUser, board } = req
    const { id: boardId, groupId, taskId, commentId } = req.params

    const comment = _findComment(board, groupId, taskId, commentId)
    if (!comment) return res.status(404).send({ err: 'Comment not found' })
    // The author, the board owner, or an admin may delete a comment
    if (!_isSameUser(comment.byMember, loggedinUser) && !boardService.isBoardOwner(board, loggedinUser)) {
        return res.status(403).send({ err: 'Not Authorized' })
    }

    try {
        const task = await boardService.removeTaskComment(boardId, groupId, taskId, comment.id)
        if (!task) return res.status(404).send({ err: 'Comment not found' })
        _emit(req, { type: 'task-update', groupId, task })
        res.json({ task })
    } catch (err) {
        logger.error('Failed to remove comment', err)
        res.status(400).send({ err: 'Failed to remove comment' })
    }
}

export async function removeBoard(req, res) {
    try {
        const boardId = req.params.id
        const removedId = await boardService.remove(boardId)
        res.send(removedId)
    } catch (err) {
        logger.error('Failed to remove board', err)
        res.status(400).send({ err: 'Failed to remove board' })
    }
}

export async function addBoardMsg(req, res) {
    const { loggedinUser } = req

    try {
        const boardId = req.params.id
        const msg = {
            txt: req.body.txt,
            by: loggedinUser,
        }
        const savedMsg = await boardService.addBoardMsg(boardId, msg)
        _emit(req, { type: 'msg-add', msg: savedMsg })
        res.json(savedMsg)
    } catch (err) {
        logger.error('Failed to update board', err)
        res.status(400).send({ err: 'Failed to update board' })
    }
}

export async function removeBoardMsg(req, res) {
    const { loggedinUser, board } = req

    try {
        const boardId = req.params.id
        const { msgId } = req.params

        const msg = (board.msgs || []).find(m => m.id === msgId)
        if (!msg) return res.status(404).send({ err: 'Message not found' })

        // Only the author, the board owner, or an admin may delete a message
        const isAuthor = String(msg.by?._id) === String(loggedinUser._id)
        if (!isAuthor && !boardService.isBoardOwner(board, loggedinUser)) {
            return res.status(403).send({ err: 'Not Authorized' })
        }

        const removedId = await boardService.removeBoardMsg(boardId, msgId)
        _emit(req, { type: 'msg-remove', msgId })
        res.send(removedId)
    } catch (err) {
        logger.error('Failed to remove board msg', err)
        res.status(400).send({ err: 'Failed to remove board msg' })
    }
}

// The client sends its socket id so it isn't sent back the change it just made
function _emit(req, op) {
    socketService.emitToBoard(req.params.id, op, req.get('x-socket-id') || null)
}

function _pick(obj, keys) {
    const res = {}
    if (!obj || typeof obj !== 'object') return res
    for (const key of keys) {
        if (key in obj) res[key] = obj[key]
    }
    return res
}

// Returns null if the body contains a key that can't be a safe Mongo path
function _pickTaskFields(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    const fields = {}
    for (const [key, val] of Object.entries(body)) {
        if (PROTECTED_TASK_FIELDS.includes(key)) continue
        if (!SAFE_KEY.test(key)) return null
        fields[key] = val
    }
    return fields
}

function _findComment(board, groupId, taskId, commentId) {
    const task = board?.groups?.find(g => g.id === groupId)?.tasks?.find(t => t.id === taskId)
    return task?.comments?.find(c => String(c.id) === String(commentId)) || null
}

function _miniUser(user) {
    return { _id: user._id, fullname: user.fullname, imgUrl: user.imgUrl }
}

function _isSameUser(a, b) {
    return a?._id != null && b?._id != null && String(a._id) === String(b._id)
}

function _isNonEmptyString(val) {
    return typeof val === 'string' && val.trim().length > 0
}

function _isIndex(val) {
    return Number.isInteger(val) && val >= 0
}
