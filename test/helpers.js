import request from 'supertest'
import { ObjectId } from 'mongodb'

import { app } from '../app.js'
import { authService } from '../api/auth/auth.service.js'
import { dbService } from '../services/db.service.js'

export const api = () => request(app)

let gUserCount = 0

// Signs up a new user through the API.
// Returns the user and the Cookie header to authenticate as them.
// (The login cookie is `Secure`, so Supertest's cookie jar won't resend it over
// plain http - we pass it explicitly instead.)
export async function signupUser(fields = {}) {
	gUserCount++
	const credentials = {
		username: `user${gUserCount}`,
		password: 'secret123',
		fullname: `User ${gUserCount}`,
		...fields,
	}
	const res = await api().post('/api/auth/signup').send(credentials)
	if (res.status !== 200) throw new Error(`signup failed: ${res.status} ${JSON.stringify(res.body)}`)
	return { user: res.body, cookie: getLoginCookie(res), credentials }
}

// Signed admin session without going through signup (signup never creates admins)
export function adminCookie() {
	const token = authService.getLoginToken({ _id: new ObjectId().toString(), fullname: 'Admin', isAdmin: true })
	return `loginToken=${encodeURIComponent(token)}`
}

export function getLoginCookie(res) {
	const cookie = (res.headers['set-cookie'] || []).find(c => c.startsWith('loginToken='))
	return cookie ? cookie.split(';')[0] : null
}

export async function createBoard(cookie, fields = { title: 'Test board' }) {
	const res = await api().post('/api/board').set('Cookie', cookie).send(fields)
	if (res.status !== 200) throw new Error(`createBoard failed: ${res.status} ${JSON.stringify(res.body)}`)
	return res.body
}

// Adds a member straight in the DB (fast setup for tests that aren't about the members API)
export async function addMember(boardId, user) {
	const collection = await dbService.getCollection('board')
	await collection.updateOne(
		{ _id: ObjectId.createFromHexString(boardId) },
		{ $push: { members: { _id: user._id, fullname: user.fullname, imgUrl: user.imgUrl } } }
	)
}

export async function getBoardFromDb(boardId) {
	const collection = await dbService.getCollection('board')
	return collection.findOne({ _id: ObjectId.createFromHexString(boardId) })
}

// A board with one group holding one task, owned by `owner`
export async function createBoardWithTask(cookie) {
	const board = await createBoard(cookie)
	const group = (await api().post(`/api/board/${board._id}/group`).set('Cookie', cookie).send({ title: 'To do' })).body
	const task = (await api().post(`/api/board/${board._id}/group/${group.id}/task`).set('Cookie', cookie).send({ title: 'First task' })).body
	return { board, group, task }
}
