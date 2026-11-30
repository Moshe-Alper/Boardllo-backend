import { Server } from 'socket.io'
import { logger } from './logger.service.js'
import { authService } from '../api/auth/auth.service.js'
import { boardService } from '../api/board/board.service.js'

let gIo = null

export function setupSocketAPI(http) {
    gIo = new Server(http, {
        cors: {
            origin: process.env.NODE_ENV === 'production' 
                ? ['your-production-domain'] 
                : ['http://localhost:5173', 'http://localhost:3000'],
            credentials: true
        }
    })

    // Authenticate every socket from the same httpOnly loginToken cookie the REST API uses.
    // Anonymous sockets may still connect (e.g. to receive public broadcasts),
    // but cannot join board/task rooms or send board/task events.
    gIo.use((socket, next) => {
        const token = _getCookie(socket.handshake.headers.cookie, 'loginToken')
        socket.data.user = token ? authService.validateToken(token) : null
        next()
    })

    gIo.on('connection', socket => {
        const user = socket.data.user
        if (user) socket.userId = String(user._id)
        logger.info(`New connected socket [id: ${socket.id}]${user ? ` user: ${user._id}` : ' (anonymous)'}`)

        socket.on('disconnect', () => {
            logger.info(`Socket disconnected [id: ${socket.id}]`)
        })

        // Board-related events
        socket.on('board-join', async boardId => {
            if (socket.boardId === boardId) return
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

        socket.on('board-update', async ({ boardId, updatedBoard } = {}) => {
            // Only relay into the room this socket was authorized to join,
            // re-checking membership in case it was revoked since joining
            if (!boardId || socket.boardId !== boardId) return
            if (!updatedBoard || String(updatedBoard._id) !== boardId) return
            if (!await _canAccessBoard(socket, boardId)) return
            logger.info(`Board updated: ${boardId}`)
            socket.broadcast.to(boardId).emit('board-updated', updatedBoard)
        })

        socket.on('card-move', async ({ boardId, card } = {}) => {
            if (!boardId || socket.boardId !== boardId || !card) return
            if (!await _canAccessBoard(socket, boardId)) return
            logger.info(`Card moved: ${card.id} on board ${boardId}`)
            socket.broadcast.to(boardId).emit('card-moved', card)
        })

        // Task and Comment events
        socket.on('join-task', async taskId => {
            if (socket.myTask === taskId) return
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

        // comment-* events only go to the task room this socket was authorized to join
        for (const type of ['comment-added', 'comment-updated', 'comment-removed']) {
            socket.on(type, updatedTask => {
                if (!socket.myTask || !updatedTask || String(updatedTask.id) !== socket.myTask) return
                logger.info(`${type} in task ${updatedTask.id}`)
                socket.broadcast.to(socket.myTask).emit(type, updatedTask)
            })
        }

        // User session management.
        // The user id comes from the verified cookie, never from the client payload.
        socket.on('set-user-socket', () => {
            if (!socket.data.user) return
            socket.userId = String(socket.data.user._id)
            logger.info(`Setting socket.userId = ${socket.userId} for socket [id: ${socket.id}]`)
        })

        socket.on('unset-user-socket', () => {
            logger.info(`Removing socket.userId for socket [id: ${socket.id}]`)
            delete socket.userId
        })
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

async function emitTo({ type, data, label }) {
    if (label) gIo.to('watching:' + label).emit(type, data)
    else gIo.emit(type, data)
}

async function emitToUser({ type, data, userId }) {
    userId = userId.toString()
    const socket = await _getUserSocket(userId)

    if (socket) {
        logger.info(`Emitting event: ${type} to user: ${userId} socket [id: ${socket.id}]`)
        socket.emit(type, data)
    } else {
        logger.info(`No active socket for user: ${userId}`)
    }
}

async function broadcast({ type, data, room = null, userId }) {
    userId = userId.toString()
    
    logger.info(`Broadcasting event: ${type}`)
    const excludedSocket = await _getUserSocket(userId)
    if (room && excludedSocket) {
        logger.info(`Broadcast to room ${room} excluding user: ${userId}`)
        excludedSocket.broadcast.to(room).emit(type, data)
    } else if (excludedSocket) {
        logger.info(`Broadcast to all excluding user: ${userId}`)
        excludedSocket.broadcast.emit(type, data)
    } else if (room) {
        logger.info(`Emit to room: ${room}`)
        gIo.to(room).emit(type, data)
    } else {
        logger.info(`Emit to all`)
        gIo.emit(type, data)
    }
}

async function _getUserSocket(userId) {
    const sockets = await _getAllSockets()
    const socket = sockets.find(s => s.userId === userId)
    return socket
}

async function _getAllSockets() {
    const sockets = await gIo.fetchSockets()
    return sockets
}

export const socketService = {
    setupSocketAPI,
    emitTo,
    emitToUser,
    broadcast,
}