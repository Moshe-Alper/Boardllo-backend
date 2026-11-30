// An error that should reach the client with a specific HTTP status.
// Anything else thrown in a route is treated as a 500 by the error middleware.
export class HttpError extends Error {
	constructor(status, message, details) {
		super(message)
		this.name = 'HttpError'
		this.status = status
		if (details) this.details = details
	}
}

export const badRequest = (message = 'Bad request', details) => new HttpError(400, message, details)
export const unauthorized = (message = 'Not Authenticated') => new HttpError(401, message)
export const forbidden = (message = 'Not Authorized') => new HttpError(403, message)
export const notFound = (message = 'Not found') => new HttpError(404, message)
export const conflict = (message = 'Conflict') => new HttpError(409, message)

// Express 4 doesn't catch rejected promises from async handlers.
// Wrapping a handler forwards them to the error middleware instead of
// leaving the request hanging (or crashing on an unhandled rejection).
export function asyncHandler(fn) {
	return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)
}
