import { socketService } from '../../services/socket.service.js'
import { makeId } from '../../services/util.service.js'
import { forbidden, notFound } from '../../services/errors.js'
import { boardService } from './board.service.js'

// Request bodies and queries are validated by the zod schemas in board.schema.js
// (see board.routes.js), so handlers here can trust req.body / req.query.
// Errors are thrown and turned into responses by the error middleware.

export async function getBoards(req, res) {
    const boards = await boardService.query(req.query, req.loggedinUser)
    res.json(boards)
}

export async function getBoardById(req, res) {
    // Loaded and access-checked by requireBoardMember
    res.json(req.board)
}

export async function addBoard(req, res) {
    const { loggedinUser } = req
    const board = {
        ...req.body,
        owner: loggedinUser,
        members: [loggedinUser],
        groups: [],
        msgs: [],
    }
    const addedBoard = await boardService.add(board)
    res.json(addedBoard)
}

export async function patchBoard(req, res) {
    const fields = req.body
    await boardService.patchBoard(req.params.id, fields)
    _emit(req, { type: 'board-patch', fields })
    res.json(fields)
}

export async function removeBoard(req, res) {
    const removedId = await boardService.remove(req.params.id)
    res.send(removedId)
}

// --- Groups ---------------------------------------------------------------

export async function addGroup(req, res) {
    const group = {
        archivedAt: null,
        style: {},
        isCollapsed: false,
        ...req.body,
        id: makeId(8),
        tasks: [],
    }
    await boardService.addGroup(req.params.id, group)
    _emit(req, { type: 'group-add', group })
    res.json(group)
}

export async function patchGroup(req, res) {
    const { id: boardId, groupId } = req.params
    const fields = req.body
    const group = await boardService.patchGroup(boardId, groupId, fields)
    if (!group) throw notFound('Group not found')
    _emit(req, { type: 'group-patch', groupId, fields })
    res.json(group)
}

export async function removeGroup(req, res) {
    const { id: boardId, groupId } = req.params
    const isRemoved = await boardService.removeGroup(boardId, groupId)
    if (!isRemoved) throw notFound('Group not found')
    _emit(req, { type: 'group-remove', groupId })
    res.send(groupId)
}

export async function moveGroup(req, res) {
    const { id: boardId, groupId } = req.params
    const { toIndex } = req.body
    const isMoved = await boardService.moveGroup(boardId, groupId, toIndex)
    if (!isMoved) throw notFound('Group not found')
    const op = { type: 'group-move', groupId, toIndex }
    _emit(req, op)
    res.json(op)
}

// --- Tasks ----------------------------------------------------------------

export async function addTask(req, res) {
    const { id: boardId, groupId } = req.params
    const task = {
        ...req.body,
        id: makeId(8),
        comments: [],
        createdAt: Date.now(),
        byMember: _miniUser(req.loggedinUser),
    }
    const isAdded = await boardService.addTask(boardId, groupId, task)
    if (!isAdded) throw notFound('Group not found')
    _emit(req, { type: 'task-add', groupId, task })
    res.json(task)
}

export async function patchTask(req, res) {
    const { id: boardId, groupId, taskId } = req.params
    const task = await boardService.patchTask(boardId, groupId, taskId, req.body)
    if (!task) throw notFound('Task not found')
    _emit(req, { type: 'task-update', groupId, task })
    res.json(task)
}

export async function removeTask(req, res) {
    const { id: boardId, groupId, taskId } = req.params
    const isRemoved = await boardService.removeTask(boardId, groupId, taskId)
    if (!isRemoved) throw notFound('Task not found')
    _emit(req, { type: 'task-remove', groupId, taskId })
    res.send(taskId)
}

export async function moveTask(req, res) {
    const { id: boardId, taskId } = req.params
    const { toGroupId, toIndex } = req.body
    const isMoved = await boardService.moveTask(boardId, taskId, toGroupId, toIndex)
    if (!isMoved) throw notFound('Task or group not found')
    const op = { type: 'task-move', taskId, toGroupId, toIndex }
    _emit(req, op)
    res.json(op)
}

// --- Task comments --------------------------------------------------------

export async function addTaskComment(req, res) {
    const { id: boardId, groupId, taskId } = req.params
    const comment = {
        id: makeId(8),
        txt: req.body.txt,
        createdAt: Date.now(),
        byMember: _miniUser(req.loggedinUser),
    }
    const task = await boardService.addTaskComment(boardId, groupId, taskId, comment)
    if (!task) throw notFound('Task not found')
    _emit(req, { type: 'task-update', groupId, task })
    res.json({ comment, task })
}

export async function updateTaskComment(req, res) {
    const { loggedinUser, board } = req
    const { id: boardId, groupId, taskId, commentId } = req.params

    const comment = _findComment(board, groupId, taskId, commentId)
    if (!comment) throw notFound('Comment not found')
    // Only the author may edit a comment
    if (!_isSameUser(comment.byMember, loggedinUser)) throw forbidden()

    // Use the stored id as-is: older comments have numeric ids
    const task = await boardService.updateTaskComment(boardId, groupId, taskId, comment.id, req.body.txt)
    if (!task) throw notFound('Comment not found')
    _emit(req, { type: 'task-update', groupId, task })
    res.json({ task })
}

export async function removeTaskComment(req, res) {
    const { loggedinUser, board } = req
    const { id: boardId, groupId, taskId, commentId } = req.params

    const comment = _findComment(board, groupId, taskId, commentId)
    if (!comment) throw notFound('Comment not found')
    // The author, the board owner, or an admin may delete a comment
    if (!_isSameUser(comment.byMember, loggedinUser) && !boardService.isBoardOwner(board, loggedinUser)) {
        throw forbidden()
    }

    const task = await boardService.removeTaskComment(boardId, groupId, taskId, comment.id)
    if (!task) throw notFound('Comment not found')
    _emit(req, { type: 'task-update', groupId, task })
    res.json({ task })
}

// --- Board messages -------------------------------------------------------

export async function addBoardMsg(req, res) {
    const msg = {
        txt: req.body.txt,
        by: _miniUser(req.loggedinUser),
    }
    const savedMsg = await boardService.addBoardMsg(req.params.id, msg)
    _emit(req, { type: 'msg-add', msg: savedMsg })
    res.json(savedMsg)
}

export async function removeBoardMsg(req, res) {
    const { loggedinUser, board } = req
    const { id: boardId, msgId } = req.params

    const msg = (board.msgs || []).find(m => m.id === msgId)
    if (!msg) throw notFound('Message not found')

    // Only the author, the board owner, or an admin may delete a message
    if (!_isSameUser(msg.by, loggedinUser) && !boardService.isBoardOwner(board, loggedinUser)) {
        throw forbidden()
    }

    const removedId = await boardService.removeBoardMsg(boardId, msgId)
    _emit(req, { type: 'msg-remove', msgId })
    res.send(removedId)
}

// The client sends its socket id so it isn't sent back the change it just made
function _emit(req, op) {
    socketService.emitToBoard(req.params.id, op, req.get('x-socket-id') || null)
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
