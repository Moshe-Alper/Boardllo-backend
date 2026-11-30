import { logger } from '../services/logger.service.js'
import { boardService } from '../api/board/board.service.js'

// Must run after requireAuth (relies on req.loggedinUser).
// Loads the board from req.params.id, verifies access, and attaches it as req.board.
export async function requireBoardMember(req, res, next) {
	await _requireBoardAccess(req, res, next, { ownerOnly: false })
}

// Like requireBoardMember, but only the board owner (or an admin) may pass.
export async function requireBoardOwner(req, res, next) {
	await _requireBoardAccess(req, res, next, { ownerOnly: true })
}

async function _requireBoardAccess(req, res, next, { ownerOnly }) {
	const { loggedinUser } = req
	if (!loggedinUser) return res.status(401).send('Not Authenticated')

	let board
	try {
		board = await boardService.getById(req.params.id)
	} catch (err) {
		return res.status(400).send('Invalid board id')
	}
	if (!board) return res.status(404).send('Board not found')

	const hasAccess = ownerOnly
		? boardService.isBoardOwner(board, loggedinUser)
		: boardService.isBoardMember(board, loggedinUser)

	if (!hasAccess) {
		logger.warn(`User ${loggedinUser._id} denied ${ownerOnly ? 'owner' : 'member'} access to board ${req.params.id}`)
		return res.status(403).send('Not Authorized')
	}

	req.board = board
	next()
}
