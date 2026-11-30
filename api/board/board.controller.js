import { logger } from '../../services/logger.service.js'
import { boardService } from './board.service.js'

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

export async function updateBoard(req, res) {
    const { body: board } = req
    // Loaded and access-checked by requireBoardMember
    const existingBoard = req.board

    try {
        // The URL id is the one that was authorized - never trust an id from the body
        board._id = req.params.id

        // Ensure members array is preserved from existing board if not provided
        if (!board.members || board.members.length === 0) {
            board.members = existingBoard.members || []
        }

        // Messages are only changed through the msg endpoints, so a PUT
        // can't be used to rewrite or delete other users' messages
        board.msgs = existingBoard.msgs || []

        if (board.groups) {
            board.groups = board.groups.map(group => ({
                ...group,
                tasks: group.tasks || []
            }))
        }

        const updatedBoard = await boardService.update(board)
        res.json(updatedBoard)
    } catch (err) {
        logger.error('Failed to update board', err)
        res.status(400).send({ err: 'Failed to update board' })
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
        res.send(removedId)
    } catch (err) {
        logger.error('Failed to remove board msg', err)
        res.status(400).send({ err: 'Failed to remove board msg' })
    }
}
