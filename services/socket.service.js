import { Server } from 'socket.io'
import { logger } from './logger.service.js'
import { authService } from '../api/auth/auth.service.js'
import { boardService } from '../api/board/board.service.js'
import { allowedOrigins } from '../config/index.js'

let gIo = null

export function setupSocketAPI(http) {
    gIo = new Server(http, {
        // Same list as Express (see app.js)
        cors: { origin: allowedOrigins, credentials: true }
    })

    // Authenticate every socket from the same httpOnly loginToken cookie the REST API uses.
    // Anonymous sockets may still connect, but cannot join board/task rooms or send board/task events.
    gIo.use((socket, next) => {
        const token = _getCookie(socket.handshake.headers.cookie, 'loginToken')
        socket.data.user = token ? authService.validateToken(token) : null
        next()
    })

    gIo.on('connection', socket => {
        const user = socket.data.user
        if (user) {
            // Every tab of a user shares this room, for events about them (see emitToUserRoom)
            socket.join(_userRoom(user._id))
        }
        logger.info(`New connected socket [id: ${socket.id}]${user ? ` user: ${user._id}` : ' (anonymous)'}`)

        socket.on('disconnect', () => {
            logger.info(`Socket disconnected [id: ${socket.id}]`)
        })

        // Board-related events
        socket.on('board-join', async boardId => {
            // Also check the room itself: removeUserFromBoard may have taken the socket out
            if (socket.boardId === boardId && socket.rooms.has(boardId)) return
            if (!await _canAccessBoard(socket, boardId)) {
                logger.warn(`Socket [id: ${socket.id}] denied joining board ${boardId}`)
                return
            }
            if (socket.boardId) {
                socket.leave(socket.boardId)
                logger.info(`Socket is leaving board ${socket.boardId} [id: ${socket.id}]`)
            }
            socket.join(boardId)
            socket.boardId = boardId
            logger.info(`Socket is joining board ${boardId} [id: ${socket.id}]`)
        })

        socket.on('board-leave', boardId => {
            if (!socket.boardId || socket.boardId !== boardId) return
            socket.leave(boardId)
            logger.info(`Socket is leaving board ${boardId} [id: ${socket.id}]`)
            delete socket.boardId
        })

        // Board changes are no longer relayed from clients: the server emits
        // 'board-op' itself after saving each change (see emitToBoard)

        // Task and Comment events
        socket.on('join-task', async taskId => {
            if (socket.myTask === taskId && socket.rooms.has(taskId)) return
            if (!await _canAccessTask(socket, taskId)) {
                logger.warn(`Socket [id: ${socket.id}] denied joining task ${taskId}`)
                return
            }
            if (socket.myTask) {
                socket.leave(socket.myTask)
                logger.info(`Socket is leaving task ${socket.myTask} [id: ${socket.id}]`)
            }
            socket.join(taskId)
            socket.myTask = taskId
            logger.info(`Socket is joining task ${taskId} [id: ${socket.id}]`)
        })

        socket.on('leave-task', taskId => {
            if (socket.myTask === taskId) {
                socket.leave(taskId)
                delete socket.myTask
                logger.info(`Socket is leaving task ${taskId} [id: ${socket.id}]`)
            }
        })

        socket.on('user-typing', ({ taskId } = {}) => {
            if (!taskId || socket.myTask !== taskId) return
            // Use the authenticated name rather than whatever the client claims
            const username = socket.data.user.fullname
            socket.broadcast.to(taskId).emit('user-typing', { username })
        })

        socket.on('user-stopped-typing', ({ taskId } = {}) => {
            if (!taskId || socket.myTask !== taskId) return
            socket.broadcast.to(taskId).emit('user-stopped-typing')
        })
    })
}

// Disconnects every client and closes the underlying HTTP server
export function closeSocketAPI() {
    if (!gIo) return Promise.resolve()
    return new Promise(resolve => {
        gIo.close(() => resolve())
        gIo = null
    })
}

async function _canAccessBoard(socket, boardId) {
    if (!socket.data.user || typeof boardId !== 'string') return false
    try {
        const board = await boardService.getAccessInfo(boardId)
        return boardService.isBoardMember(board, socket.data.user)
    } catch (err) {
        logger.error(`Board access check failed for ${boardId}`, err)
        return false
    }
}

async function _canAccessTask(socket, taskId) {
    if (!socket.data.user || typeof taskId !== 'string') return false
    try {
        const board = await boardService.getAccessInfoByTaskId(taskId)
        return boardService.isBoardMember(board, socket.data.user)
    } catch (err) {
        logger.error(`Task access check failed for ${taskId}`, err)
        return false
    }
}

function _getCookie(cookieHeader, name) {
    if (!cookieHeader) return null
    for (const part of cookieHeader.split(';')) {
        const idx = part.indexOf('=')
        if (idx === -1) continue
        if (part.slice(0, idx).trim() !== name) continue
        try {
            return decodeURIComponent(part.slice(idx + 1).trim())
        } catch {
            return null
        }
    }
    return null
}

// Sends a saved board change to everyone viewing that board.
// The socket that made the change (sent by the client as X-Socket-Id) is skipped,
// since it already applied the change itself.
function emitToBoard(boardId, op, excludeSocketId = null) {
    if (!gIo) return
    let target = gIo.to(String(boardId))
    if (excludeSocketId) target = target.except(excludeSocketId)
    target.emit('board-op', { ...op, boardId: String(boardId) })
}

// Takes every open socket of `userId` out of the board's room and out of the
// rooms of the given tasks (task details / typing), e.g. after they are removed
// from the board - so they stop getting its updates without having to reconnect.
async function removeUserFromBoard(boardId, userId, taskIds = []) {
    if (!gIo) return
    const rooms = [String(boardId), ...taskIds.map(String)]
    const sockets = await gIo.in(rooms).fetchSockets()
    for (const socket of sockets) {
        if (String(socket.data.user?._id) !== String(userId)) continue
        for (const room of rooms) socket.leave(room)
        logger.info(`Removed socket [id: ${socket.id}] of user ${userId} from board ${boardId}`)
    }
}

// Sends an event to every open socket of one user (all their tabs), even when
// they aren't viewing a board - e.g. "you were added to / removed from a board".
// The socket that made the change (X-Socket-Id) is skipped.
function emitToUserRoom(userId, type, data, excludeSocketId = null) {
    if (!gIo) return
    let target = gIo.to(_userRoom(userId))
    if (excludeSocketId) target = target.except(excludeSocketId)
    target.emit(type, data)
}

function _userRoom(userId) {
    return 'user:' + String(userId)
}

export const socketService = {
    setupSocketAPI,
    closeSocketAPI,
    emitToBoard,
    removeUserFromBoard,
    emitToUserRoom,
}