import { authService, TOKEN_TTL_MS } from './auth.service.js'
import { logger } from '../../services/logger.service.js'
import { unauthorized } from '../../services/errors.js'

const COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: 'strict' }
// The cookie lives as long as the token inside it
const LOGIN_COOKIE_OPTIONS = { ...COOKIE_OPTIONS, maxAge: TOKEN_TTL_MS }

// Bodies are validated by auth.schema.js; failures are thrown to the error middleware

export async function login(req, res) {
	const { username, password } = req.body
	const user = await authService.login(username, password)
	const loginToken = authService.getLoginToken(user)

	logger.info(`User login: ${user._id}`)

	res.cookie('loginToken', loginToken, LOGIN_COOKIE_OPTIONS)
	res.json(user)
}

export async function signup(req, res) {
	// Never log credentials
	const credentials = req.body
	await authService.signup(credentials)

	const user = await authService.login(credentials.username, credentials.password)
	logger.info(`User signup: ${user._id}`)

	const loginToken = authService.getLoginToken(user)
	res.cookie('loginToken', loginToken, LOGIN_COOKIE_OPTIONS)
	res.json(user)
}

export async function logout(req, res) {
	res.clearCookie('loginToken', COOKIE_OPTIONS)
	res.send({ msg: 'Logged out successfully' })
}

// Who is logged in, read fresh from the DB. Also renews the login (sliding expiry).
// Runs after requireAuth, so req.loggedinUser holds a valid, unexpired token's user.
export async function getMe(req, res) {
	const user = await authService.getCurrentUser(req.loggedinUser)
	if (!user) {
		// The account was deleted while this login was still valid
		res.clearCookie('loginToken', COOKIE_OPTIONS)
		throw unauthorized()
	}
	res.cookie('loginToken', authService.getLoginToken(user), LOGIN_COOKIE_OPTIONS)
	res.json(user)
}
