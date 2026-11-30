import { logger } from '../services/logger.service.js'

// Must run after requireAuth. Only the user named in req.params.id (or an admin) may pass.
export function requireSelfOrAdmin(req, res, next) {
	const { loggedinUser } = req
	if (!loggedinUser) return res.status(401).send('Not Authenticated')

	const isSelf = String(loggedinUser._id) === String(req.params.id)
	if (!isSelf && !loggedinUser.isAdmin) {
		logger.warn(`User ${loggedinUser._id} attempted to modify user ${req.params.id}`)
		return res.status(403).send('Not Authorized')
	}
	next()
}
