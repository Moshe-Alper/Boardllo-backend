import Cryptr from 'cryptr'
import bcrypt from 'bcrypt'

import { userService } from '../user/user.service.js'
import { logger } from '../../services/logger.service.js'
import { conflict, unauthorized } from '../../services/errors.js'

if (!process.env.SECRET) {
	throw new Error('SECRET environment variable is required (set it in backend/.env)')
}
const cryptr = new Cryptr(process.env.SECRET)

// How long a login lasts. GET /api/auth/me issues a fresh token, so people
// who keep using the app stay logged in; an idle or stolen token stops working.
export const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000

export const authService = {
	signup,
	login,
	getLoginToken,
	validateToken,
	getCurrentUser,
}

async function login(username, password) {
	logger.debug(`auth.service - login with username: ${username}`)

	const user = await userService.getByUsername(username)
	if (!user || !password) throw unauthorized('Invalid username or password')

	const match = await bcrypt.compare(password, user.password)
	if (!match) throw unauthorized('Invalid username or password')

	delete user.password
	user._id = user._id.toString()
	return user
}

async function signup({ username, password, fullname, imgUrl }) {
	const saltRounds = 10

	// Fields are validated by signupBody (auth.schema.js) before reaching here
	logger.debug(`auth.service - signup with username: ${username}, fullname: ${fullname}`)

	const userImgUrl = imgUrl || generateAvatarUrl(fullname)

	const userExist = await userService.getByUsername(username)
	if (userExist) throw conflict('Username already taken')

	const hash = await bcrypt.hash(password, saltRounds)
	return userService.add({ username, password: hash, fullname, imgUrl: userImgUrl })
}

function getLoginToken(user) {
	const userInfo = { 
        _id: user._id, 
        fullname: user.fullname, 
        imgUrl: user.imgUrl,
        isAdmin: user.isAdmin,
        exp: Date.now() + TOKEN_TTL_MS,
    }
	return cryptr.encrypt(JSON.stringify(userInfo))
}

function validateToken(loginToken) {
	try {
		const json = cryptr.decrypt(loginToken)
		const { exp, ...loggedinUser } = JSON.parse(json)
		// Tokens without an expiry were issued before expiry existed: treat them as expired
		if (!Number.isFinite(exp) || exp <= Date.now()) {
			logger.info('Expired login token')
			return null
		}
		return loggedinUser
	} catch (err) {
		logger.warn('Invalid login token')
	}
	return null
}

// The logged-in user as stored now (name, picture and admin flag may have
// changed since the token was issued), or null if the account no longer exists
async function getCurrentUser(loggedinUser) {
	const user = await userService.getById(String(loggedinUser._id))
	if (!user) return null
	delete user.givenReviews
	user._id = user._id.toString()
	return user
}

function generateAvatarUrl(fullname) {
    const initial = fullname ? fullname.charAt(0).toUpperCase() : 'U'
    return `https://ui-avatars.com/api/?name=${initial}&background=random&size=200&bold=true`
}