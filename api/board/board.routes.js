import express from 'express'

import { requireAuth } from '../../middlewares/requireAuth.middleware.js'
import { log } from '../../middlewares/logger.middleware.js'
import { requireBoardMember, requireBoardOwner } from '../../middlewares/requireBoardMember.middleware.js'

import { getBoards, getBoardById, addBoard, updateBoard, removeBoard, addBoardMsg, removeBoardMsg } from './board.controller.js'

const router = express.Router()

// Every board route requires a logged-in user
router.use(requireAuth)

router.get('/', log, getBoards) // returns only boards the user owns / is a member of
router.get('/:id', log, requireBoardMember, getBoardById)
router.post('/', log, addBoard)
router.put('/:id', requireBoardMember, updateBoard)
router.delete('/:id', requireBoardOwner, removeBoard)

router.post('/:id/msg', requireBoardMember, addBoardMsg)
router.delete('/:id/msg/:msgId', requireBoardMember, removeBoardMsg)

export const boardRoutes = router