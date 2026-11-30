import { authService } from './auth.service.js'
import { logger } from '../../services/logger.service.js'

const COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: 'strict' }

// Bodies are validated by auth.schema.js; failures are thrown to the error middleware

export async function login(req, res) {
	const { username, password } = req.body
	const user = await authService.login(username, password)
	const loginToken = authService.getLoginToken(user)

	logger.info(`User login: ${user._id}`)

	res.cookie('loginToken', loginToken, COOKIE_OPTIONS)
	res.json(user)
}

export async function signup(req, res) {
	// Never log credentials
	const credentials = req.body
	await authService.signup(credentials)

	const user = await authService.login(credentials.username, credentials.password)
	logger.info(`User signup: ${user._id}`)

	const loginToken = authService.getLoginToken(user)
	res.cookie('loginToken', loginToken, COOKIE_OPTIONS)
	res.json(user)
}

export async function logout(req, res) {
	res.clearCookie('loginToken', COOKIE_OPTIONS)
	res.send({ msg: 'Logged out successfully' })
}
