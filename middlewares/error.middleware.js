import { logger } from '../services/logger.service.js'

// Unknown /api/* routes answer JSON 404 instead of falling through to the SPA's index.html
export function apiNotFound(req, res) {
	res.status(404).json({ err: 'Not found' })
}

// Must be registered last. Every error passed to next(err) or thrown from an
// asyncHandler-wrapped route ends up here, so all error responses share one shape:
// { err: string, details?: [...] }
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
	if (res.headersSent) return next(err)

	const status = _getStatus(err)
	if (status >= 500) {
		logger.error(`${req.method} ${req.originalUrl} failed`, err)
	} else {
		logger.warn(`${req.method} ${req.originalUrl} -> ${status}: ${err.message}`)
	}

	const body = { err: status >= 500 ? 'Internal server error' : err.message || 'Request failed' }
	if (status < 500 && err.details) body.details = err.details
	res.status(status).json(body)
}

function _getStatus(err) {
	// Our own HttpError, and errors from body-parser (bad JSON, body too large),
	// carry a client-facing 4xx status
	const status = err?.status ?? err?.statusCode
	if (Number.isInteger(status) && status >= 400 && status < 600) return status
	return 500
}
