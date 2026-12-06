import express from 'express'

import { requireAuth } from '../../middlewares/requireAuth.middleware.js'
import { log } from '../../middlewares/logger.middleware.js'
import { requireBoardMember, requireBoardOwner } from '../../middlewares/requireBoardMember.middleware.js'
import { validate } from '../../middlewares/validate.middleware.js'
import { asyncHandler as h } from '../../services/errors.js'

import {
    getBoards, getBoardById, addBoard, copyBoard, patchBoard, removeBoard,
    addGroup, patchGroup, removeGroup, moveGroup,
    addTask, patchTask, removeTask, moveTask,
    addTaskComment, updateTaskComment, removeTaskComment,
    addMember, removeMember,
    addBoardMsg, removeBoardMsg,
} from './board.controller.js'
import {
    boardQuery, addBoardBody, copyBoardBody, patchBoardBody,
    addGroupBody, patchGroupBody, moveGroupBody,
    addTaskBody, patchTaskBody, moveTaskBody,
    commentBody, msgBody, addMemberBody,
} from './board.schema.js'

const router = express.Router()

// Every board route requires a logged-in user.
// Order on each route: access check (401/403/404) -> body validation (400) -> handler.
router.use(requireAuth)

router.get('/', log, validate({ query: boardQuery }), h(getBoards)) // only boards the user owns / is a member of
router.get('/:id', log, requireBoardMember, h(getBoardById))
router.post('/', log, validate({ body: addBoardBody }), h(addBoard))
router.post('/:id/copy', log, requireBoardMember, validate({ body: copyBoardBody }), h(copyBoard))
router.patch('/:id', requireBoardMember, validate({ body: patchBoardBody }), h(patchBoard))
router.delete('/:id', requireBoardOwner, h(removeBoard))

// Each change is its own small request, saved with a targeted Mongo update.
// There is deliberately no "PUT the whole board" route: members and msgs
// can't be written by clients, and concurrent edits don't overwrite each other.
router.post('/:id/group', requireBoardMember, validate({ body: addGroupBody }), h(addGroup))
router.patch('/:id/group/:groupId', requireBoardMember, validate({ body: patchGroupBody }), h(patchGroup))
router.delete('/:id/group/:groupId', requireBoardMember, h(removeGroup))
router.put('/:id/group/:groupId/move', requireBoardMember, validate({ body: moveGroupBody }), h(moveGroup))

router.post('/:id/group/:groupId/task', requireBoardMember, validate({ body: addTaskBody }), h(addTask))
router.patch('/:id/group/:groupId/task/:taskId', requireBoardMember, validate({ body: patchTaskBody }), h(patchTask))
router.delete('/:id/group/:groupId/task/:taskId', requireBoardMember, h(removeTask))
router.put('/:id/task/:taskId/move', requireBoardMember, validate({ body: moveTaskBody }), h(moveTask))

router.post('/:id/group/:groupId/task/:taskId/comment', requireBoardMember, validate({ body: commentBody }), h(addTaskComment))
router.patch('/:id/group/:groupId/task/:taskId/comment/:commentId', requireBoardMember, validate({ body: commentBody }), h(updateTaskComment))
router.delete('/:id/group/:groupId/task/:taskId/comment/:commentId', requireBoardMember, h(removeTaskComment))

// Only the owner adds people; the owner removes anyone, a member can remove themselves (checked in the handler)
router.post('/:id/member', requireBoardOwner, validate({ body: addMemberBody }), h(addMember))
router.delete('/:id/member/:userId', requireBoardMember, h(removeMember))

router.post('/:id/msg', requireBoardMember, validate({ body: msgBody }), h(addBoardMsg))
router.delete('/:id/msg/:msgId', requireBoardMember, h(removeBoardMsg))

export const boardRoutes = router
