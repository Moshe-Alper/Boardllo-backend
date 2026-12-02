import http from 'http'
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import { io as ioClient } from 'socket.io-client'

import { app } from '../app.js'
import { setupSocketAPI, closeSocketAPI } from '../services/socket.service.js'
import { api, signupUser, createBoard } from './helpers.js'

// Live updates for member changes: the people on the board hear about them,
// and a removed member's open sockets stop getting the board's updates.

let server, url
let owner, member, board
let clients = []

beforeAll(async () => {
	server = http.createServer(app)
	setupSocketAPI(server)
	await new Promise(resolve => server.listen(0, resolve))
	url = `http://localhost:${server.address().port}`
})

afterAll(async () => {
	await closeSocketAPI() // also closes the HTTP server
})

beforeEach(async () => {
	owner = await signupUser({ fullname: 'Owner' })
	member = await signupUser({ fullname: 'Member' })
	board = await createBoard(owner.cookie)
	await api().post(`/api/board/${board._id}/member`).set('Cookie', owner.cookie).send({ userId: member.user._id })
})

afterEach(() => {
	clients.forEach(c => c.disconnect())
	clients = []
})

async function connect(cookie) {
	const socket = ioClient(url, { extraHeaders: { cookie }, transports: ['websocket'], forceNew: true })
	clients.push(socket)
	await new Promise((resolve, reject) => {
		socket.once('connect', resolve)
		socket.once('connect_error', reject)
	})
	socket.ops = []
	socket.on('board-op', op => socket.ops.push(op))
	socket.memberships = []
	socket.on('board-membership', event => socket.memberships.push(event))
	return socket
}

// The join is checked against the DB with no ack, so make board changes
// until the socket starts receiving them
async function joinBoard(socket) {
	socket.emit('board-join', board._id)
	for (let i = 0; i < 50; i++) {
		await patchTitle(`Join ${i}`)
		if (await waitFor(() => socket.ops.some(op => op.fields?.title === `Join ${i}`), 100)) return
	}
	throw new Error('socket never joined the board')
}

function patchTitle(title) {
	return api().patch(`/api/board/${board._id}`).set('Cookie', owner.cookie).send({ title })
}

async function waitFor(check, timeoutMs = 1000) {
	const end = Date.now() + timeoutMs
	while (Date.now() < end) {
		if (check()) return true
		await new Promise(r => setTimeout(r, 10))
	}
	return check()
}

describe('member updates over the socket', () => {
	it('tells the people on the board when someone is added', async () => {
		const memberSocket = await connect(member.cookie)
		await joinBoard(memberSocket)
		const other = await signupUser({ fullname: 'Other' })

		await api().post(`/api/board/${board._id}/member`).set('Cookie', owner.cookie).send({ userId: other.user._id })

		expect(await waitFor(() => memberSocket.ops.some(op => op.type === 'member-add'))).toBe(true)
		const op = memberSocket.ops.find(op => op.type === 'member-add')
		expect(op).toEqual({
			type: 'member-add',
			boardId: board._id,
			member: { _id: other.user._id, fullname: 'Other', imgUrl: other.user.imgUrl },
		})
	})

	it('tells a removed member, then stops sending them the board\'s updates', async () => {
		const memberSocket = await connect(member.cookie)
		await joinBoard(memberSocket)

		const res = await api().delete(`/api/board/${board._id}/member/${member.user._id}`).set('Cookie', owner.cookie)
		expect(res.status).toBe(200)
		expect(await waitFor(() => memberSocket.ops.some(op => op.type === 'member-remove'))).toBe(true)
		expect(memberSocket.ops.find(op => op.type === 'member-remove')).toEqual({
			type: 'member-remove',
			boardId: board._id,
			userId: member.user._id,
		})

		memberSocket.ops = []
		await patchTitle('After removal')
		// Give a (wrongly) delivered op time to arrive
		expect(await waitFor(() => memberSocket.ops.length > 0, 300)).toBe(false)

		// Re-joining is refused too, since they are no longer a member
		memberSocket.emit('board-join', board._id)
		await new Promise(r => setTimeout(r, 200))
		await patchTitle('After re-join attempt')
		expect(await waitFor(() => memberSocket.ops.length > 0, 300)).toBe(false)
	})

	it('lets a member who is added back join again on the same socket', async () => {
		const memberSocket = await connect(member.cookie)
		await joinBoard(memberSocket)

		await api().delete(`/api/board/${board._id}/member/${member.user._id}`).set('Cookie', owner.cookie)
		await api().post(`/api/board/${board._id}/member`).set('Cookie', owner.cookie).send({ userId: member.user._id })

		await joinBoard(memberSocket)
	})
})

// 'board-membership' goes to the user's own room, so it reaches them even when
// they aren't viewing the board (e.g. on the board list)
describe('membership events to the user themselves', () => {
	it('tells every tab of a user they were added, without them joining the board', async () => {
		const other = await signupUser({ fullname: 'Other' })
		const tab1 = await connect(other.cookie)
		const tab2 = await connect(other.cookie)
		const bystander = await connect(member.cookie)

		await api().post(`/api/board/${board._id}/member`).set('Cookie', owner.cookie).send({ userId: other.user._id })

		const expected = { type: 'added', boardId: board._id, title: board.title }
		expect(await waitFor(() => tab1.memberships.length && tab2.memberships.length)).toBeTruthy()
		expect(tab1.memberships).toEqual([expected])
		expect(tab2.memberships).toEqual([expected])
		// Only the added user hears it
		expect(await waitFor(() => bystander.memberships.length > 0, 200)).toBe(false)
	})

	it('tells a user they were removed by the owner, wherever they are', async () => {
		const onBoardList = await connect(member.cookie)

		await api().delete(`/api/board/${board._id}/member/${member.user._id}`).set('Cookie', owner.cookie)

		expect(await waitFor(() => onBoardList.memberships.length > 0)).toBe(true)
		expect(onBoardList.memberships).toEqual([{ type: 'removed', boardId: board._id, title: board.title, byOwner: true }])
	})

	it('tells a member\'s other tabs they left, but not the tab they left from', async () => {
		const leavingTab = await connect(member.cookie)
		const otherTab = await connect(member.cookie)

		await api()
			.delete(`/api/board/${board._id}/member/${member.user._id}`)
			.set('Cookie', member.cookie)
			.set('X-Socket-Id', leavingTab.id)

		expect(await waitFor(() => otherTab.memberships.length > 0)).toBe(true)
		expect(otherTab.memberships).toEqual([{ type: 'removed', boardId: board._id, title: board.title, byOwner: false }])
		expect(await waitFor(() => leavingTab.memberships.length > 0, 200)).toBe(false)
	})

	it('does not put anonymous sockets in any user room', async () => {
		const anonymous = await connect('')
		await api().post(`/api/board/${board._id}/member`).set('Cookie', owner.cookie).send({ userId: (await signupUser()).user._id })
		expect(await waitFor(() => anonymous.memberships.length > 0, 200)).toBe(false)
	})
})
