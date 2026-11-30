import { logger } from '../services/logger.service.js'
import { forbidden, unauthorized } from '../services/errors.js'

// Must run after requireAuth. Only the user named in req.params.id (or an admin) may pass.
export function requireSelfOrAdmin(req, res, next) {
	const { loggedinUser } = req
	if (!loggedinUser) return next(unauthorized())

	const isSelf = String(loggedinUser._id) === String(req.params.id)
	if (!isSelf && !loggedinUser.isAdmin) {
		logger.warn(`User ${loggedinUser._id} attempted to modify user ${req.params.id}`)
		return next(forbidden())
	}
	next()
}
