import { badRequest, notFound } from '../services/errors.js'

// Validates (and replaces with the parsed result) req.body / req.query / req.params.
// Parsed values have unknown fields stripped and strings trimmed where the schema says so,
// so handlers can use them as-is.
//
// Invalid params answer 404 (`notFoundMsg`) instead of 400: a malformed id names
// a resource that can't exist, the same as a well-formed id that doesn't.
export function validate({ params, query, body, notFoundMsg = 'Not found' } = {}) {
	return (req, res, next) => {
		if (params) {
			const result = params.safeParse(req.params)
			if (!result.success) return next(notFound(notFoundMsg))
			req.params = result.data
		}
		for (const [key, schema] of [['query', query], ['body', body]]) {
			if (!schema) continue
			const result = schema.safeParse(req[key] ?? {})
			if (!result.success) return next(badRequest('Invalid request', _formatIssues(result.error, key)))
			req[key] = result.data
		}
		next()
	}
}

function _formatIssues(zodError, location) {
	return zodError.issues.map(issue => ({
		path: [location, ...issue.path].join('.'),
		message: issue.message,
	}))
}
