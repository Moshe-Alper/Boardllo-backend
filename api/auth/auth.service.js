import Cryptr from 'cryptr'
import bcrypt from 'bcrypt'

import { userService } from '../user/user.service.js'
import { logger } from '../../services/logger.service.js'
import { conflict, unauthorized } from '../../services/errors.js'

if (!process.env.SECRET) {
	throw new Error('SECRET environment variable is required (set it in backend/.env)')
}
const cryptr = new Cryptr(process.env.SECRET)

export const authService = {
	signup,
	login,
	getLoginToken,
	validateToken,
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
    }
	return cryptr.encrypt(JSON.stringify(userInfo))
}

function validateToken(loginToken) {
	try {
		const json = cryptr.decrypt(loginToken)
		const loggedinUser = JSON.parse(json)
		return loggedinUser
	} catch (err) {
		logger.warn('Invalid login token')
	}
	return null
}

function generateAvatarUrl(fullname) {
    const initial = fullname ? fullname.charAt(0).toUpperCase() : 'U'
    return `https://ui-avatars.com/api/?name=${initial}&background=random&size=200&bold=true`
}