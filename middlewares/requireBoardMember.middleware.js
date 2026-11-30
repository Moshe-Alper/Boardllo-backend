import { logger } from '../services/logger.service.js'
import { boardService } from '../api/board/board.service.js'
import { asyncHandler, forbidden, notFound, unauthorized } from '../services/errors.js'

// Must run after requireAuth (relies on req.loggedinUser).
// Loads the board from req.params.id, verifies access, and attaches it as req.board.
// A malformed id and a missing board both answer 404.
export const requireBoardMember = asyncHandler(async (req, res, next) => {
	await _requireBoardAccess(req, { ownerOnly: false })
	next()
})

// Like requireBoardMember, but only the board owner (or an admin) may pass.
export const requireBoardOwner = asyncHandler(async (req, res, next) => {
	await _requireBoardAccess(req, { ownerOnly: true })
	next()
})

async function _requireBoardAccess(req, { ownerOnly }) {
	const { loggedinUser } = req
	if (!loggedinUser) throw unauthorized()

	const board = await boardService.getById(req.params.id)
	if (!board) throw notFound('Board not found')

	const hasAccess = ownerOnly
		? boardService.isBoardOwner(board, loggedinUser)
		: boardService.isBoardMember(board, loggedinUser)

	if (!hasAccess) {
		logger.warn(`User ${loggedinUser._id} denied ${ownerOnly ? 'owner' : 'member'} access to board ${req.params.id}`)
		throw forbidden()
	}

	req.board = board
}
