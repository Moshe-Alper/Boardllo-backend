import express from 'express'

import { requireAuth } from '../../middlewares/requireAuth.middleware.js'
import { log } from '../../middlewares/logger.middleware.js'
import { requireBoardMember, requireBoardOwner } from '../../middlewares/requireBoardMember.middleware.js'

import {
    getBoards, getBoardById, addBoard, patchBoard, removeBoard,
    addGroup, patchGroup, removeGroup, moveGroup,
    addTask, patchTask, removeTask, moveTask,
    addTaskComment, updateTaskComment, removeTaskComment,
    addBoardMsg, removeBoardMsg,
} from './board.controller.js'

const router = express.Router()

// Every board route requires a logged-in user
router.use(requireAuth)

router.get('/', log, getBoards) // returns only boards the user owns / is a member of
router.get('/:id', log, requireBoardMember, getBoardById)
router.post('/', log, addBoard)
router.patch('/:id', requireBoardMember, patchBoard)
router.delete('/:id', requireBoardOwner, removeBoard)

// Each change is its own small request, saved with a targeted Mongo update.
// There is deliberately no "PUT the whole board" route: members and msgs
// can't be written by clients, and concurrent edits don't overwrite each other.
router.post('/:id/group', requireBoardMember, addGroup)
router.patch('/:id/group/:groupId', requireBoardMember, patchGroup)
router.delete('/:id/group/:groupId', requireBoardMember, removeGroup)
router.put('/:id/group/:groupId/move', requireBoardMember, moveGroup)

router.post('/:id/group/:groupId/task', requireBoardMember, addTask)
router.patch('/:id/group/:groupId/task/:taskId', requireBoardMember, patchTask)
router.delete('/:id/group/:groupId/task/:taskId', requireBoardMember, removeTask)
router.put('/:id/task/:taskId/move', requireBoardMember, moveTask)

router.post('/:id/group/:groupId/task/:taskId/comment', requireBoardMember, addTaskComment)
router.patch('/:id/group/:groupId/task/:taskId/comment/:commentId', requireBoardMember, updateTaskComment)
router.delete('/:id/group/:groupId/task/:taskId/comment/:commentId', requireBoardMember, removeTaskComment)

router.post('/:id/msg', requireBoardMember, addBoardMsg)
router.delete('/:id/msg/:msgId', requireBoardMember, removeBoardMsg)

export const boardRoutes = router