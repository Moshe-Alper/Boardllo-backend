import { describe, it, expect, beforeEach } from 'vitest'
import { ObjectId } from 'mongodb'

import { api, signupUser, adminCookie, createBoard, addMember, getBoardFromDb, createBoardWithTask } from './helpers.js'

// owner: created the board; member: added to it; outsider: neither
let owner, member, outsider

beforeEach(async () => {
	owner = await signupUser({ fullname: 'Owner' })
	member = await signupUser({ fullname: 'Member' })
	outsider = await signupUser({ fullname: 'Outsider' })
})

async function boardWithMember() {
	const setup = await createBoardWithTask(owner.cookie)
	await addMember(setup.board._id, member.user)
	return setup
}

describe('GET /api/board', () => {
	it('lists only the boards the user owns or is a member of', async () => {
		const shared = await createBoard(owner.cookie, { title: 'Shared' })
		await addMember(shared._id, member.user)
		await createBoard(owner.cookie, { title: 'Private' })
		await createBoard(outsider.cookie, { title: 'Outsider board' })

		const titles = async cookie =>
			(await api().get('/api/board').set('Cookie', cookie)).body.map(b => b.title).sort()

		expect(await titles(owner.cookie)).toEqual(['Private', 'Shared'])
		expect(await titles(member.cookie)).toEqual(['Shared'])
		expect(await titles(outsider.cookie)).toEqual(['Outsider board'])
	})

	it('lets an admin see every board', async () => {
		await createBoard(owner.cookie)
		await createBoard(outsider.cookie)
		const res = await api().get('/api/board').set('Cookie', adminCookie())
		expect(res.body).toHaveLength(2)
	})
})

describe('GET /api/board/:id', () => {
	it('lets the owner and members read the board, and refuses others', async () => {
		const { board } = await boardWithMember()
		const get = cookie => api().get(`/api/board/${board._id}`).set('Cookie', cookie)

		expect((await get(owner.cookie)).status).toBe(200)
		expect((await get(member.cookie)).status).toBe(200)

		const res = await get(outsider.cookie)
		expect(res.status).toBe(403)
		expect(res.body).toEqual({ err: 'Not Authorized' })
		expect(res.body).not.toHaveProperty('groups')
	})

	it('answers 404 for a board that does not exist', async () => {
		const res = await api().get(`/api/board/${new ObjectId()}`).set('Cookie', owner.cookie)
		expect(res.status).toBe(404)
		expect(res.body).toEqual({ err: 'Board not found' })
	})

	it('answers 404 (not a crash or a 400) for a malformed id', async () => {
		for (const badId of ['not-an-id', '123', 'zzzzzzzzzzzzzzzzzzzzzzzz']) {
			const res = await api().get(`/api/board/${badId}`).set('Cookie', owner.cookie)
			expect(res.status).toBe(404)
			expect(res.body).toEqual({ err: 'Board not found' })
		}
	})
})

describe('PATCH /api/board/:id', () => {
	it('lets members edit allowed fields', async () => {
		const { board } = await boardWithMember()
		const res = await api().patch(`/api/board/${board._id}`).set('Cookie', member.cookie).send({ title: 'Renamed' })
		expect(res.status).toBe(200)
		expect((await getBoardFromDb(board._id)).title).toBe('Renamed')
	})

	it('refuses outsiders', async () => {
		const { board } = await boardWithMember()
		const res = await api().patch(`/api/board/${board._id}`).set('Cookie', outsider.cookie).send({ title: 'Hacked' })
		expect(res.status).toBe(403)
		expect((await getBoardFromDb(board._id)).title).toBe(board.title)
	})

	it('does not let a member change the owner or the members list', async () => {
		const { board } = await boardWithMember()
		const res = await api()
			.patch(`/api/board/${board._id}`)
			.set('Cookie', member.cookie)
			.send({ owner: member.user, members: [member.user, outsider.user] })

		expect(res.status).toBe(400)
		const saved = await getBoardFromDb(board._id)
		expect(String(saved.owner._id)).toBe(owner.user._id)
		expect(saved.members.map(m => String(m._id))).not.toContain(outsider.user._id)
	})

	it('lets only the owner (or an admin) close or reopen the board', async () => {
		const { board } = await boardWithMember()
		const patch = (cookie, body) => api().patch(`/api/board/${board._id}`).set('Cookie', cookie).send(body)

		// A member can't close it, even together with an allowed change - and nothing is saved
		const res = await patch(member.cookie, { title: 'Renamed', archivedAt: Date.now() })
		expect(res.status).toBe(403)
		let saved = await getBoardFromDb(board._id)
		expect(saved.archivedAt).toBe(null)
		expect(saved.title).toBe(board.title)

		expect((await patch(owner.cookie, { archivedAt: Date.now() })).status).toBe(200)
		expect((await getBoardFromDb(board._id)).archivedAt).not.toBe(null)

		// ...nor reopen it
		expect((await patch(member.cookie, { archivedAt: null })).status).toBe(403)
		expect((await getBoardFromDb(board._id)).archivedAt).not.toBe(null)

		expect((await patch(adminCookie(), { archivedAt: null })).status).toBe(200)
		saved = await getBoardFromDb(board._id)
		expect(saved.archivedAt).toBe(null)
	})
})

describe('POST /api/board', () => {
	it('makes the creator the owner and only member, whatever the body says', async () => {
		const res = await api()
			.post('/api/board')
			.set('Cookie', outsider.cookie)
			.send({ title: 'Mine', owner: owner.user })
		expect(res.status).toBe(400)

		const board = await createBoard(outsider.cookie, { title: 'Mine' })
		expect(String(board.owner._id)).toBe(outsider.user._id)
		expect(board.members.map(m => String(m._id))).toEqual([outsider.user._id])
		expect(board.groups).toEqual([])
	})
})

describe('DELETE /api/board/:id', () => {
	it('only lets the owner delete a board', async () => {
		const { board } = await boardWithMember()
		const del = cookie => api().delete(`/api/board/${board._id}`).set('Cookie', cookie)

		expect((await del(outsider.cookie)).status).toBe(403)
		expect((await del(member.cookie)).status).toBe(403)
		expect(await getBoardFromDb(board._id)).not.toBeNull()

		expect((await del(owner.cookie)).status).toBe(200)
		expect(await getBoardFromDb(board._id)).toBeNull()
	})

	it('lets an admin delete any board', async () => {
		const { board } = await boardWithMember()
		const res = await api().delete(`/api/board/${board._id}`).set('Cookie', adminCookie())
		expect(res.status).toBe(200)
		expect(await getBoardFromDb(board._id)).toBeNull()
	})
})

describe('groups and tasks', () => {
	it('lets members add and edit tasks, and refuses outsiders', async () => {
		const { board, group, task } = await boardWithMember()
		const taskUrl = `/api/board/${board._id}/group/${group.id}/task`

		const added = await api().post(taskUrl).set('Cookie', member.cookie).send({ title: 'From member' })
		expect(added.status).toBe(200)
		expect(added.body.byMember._id).toBe(member.user._id)

		expect((await api().post(taskUrl).set('Cookie', outsider.cookie).send({ title: 'x' })).status).toBe(403)
		expect((await api().patch(`${taskUrl}/${task.id}`).set('Cookie', outsider.cookie).send({ title: 'x' })).status).toBe(403)
		expect((await api().delete(`${taskUrl}/${task.id}`).set('Cookie', outsider.cookie)).status).toBe(403)
		expect((await api().delete(`/api/board/${board._id}/group/${group.id}`).set('Cookie', outsider.cookie)).status).toBe(403)
	})

	it('does not let clients set server-owned task fields', async () => {
		const { board, group, task } = await boardWithMember()
		const res = await api()
			.patch(`/api/board/${board._id}/group/${group.id}/task/${task.id}`)
			.set('Cookie', member.cookie)
			.send({ title: 'Edited', byMember: member.user, comments: [{ txt: 'fake' }], createdAt: 1 })

		expect(res.status).toBe(200)
		expect(res.body.title).toBe('Edited')
		expect(res.body.byMember._id).toBe(owner.user._id)
		expect(res.body.comments).toEqual([])
		expect(res.body.createdAt).toBe(task.createdAt)
	})

	it('answers 404 for a group or task that does not exist', async () => {
		const { board, group } = await boardWithMember()
		const noGroup = await api().post(`/api/board/${board._id}/group/nope/task`).set('Cookie', owner.cookie).send({ title: 'x' })
		const noTask = await api().patch(`/api/board/${board._id}/group/${group.id}/task/nope`).set('Cookie', owner.cookie).send({ title: 'x' })
		expect(noGroup.status).toBe(404)
		expect(noTask.status).toBe(404)
	})
})

describe('task comments', () => {
	async function setupWithComment() {
		const setup = await boardWithMember()
		const url = `/api/board/${setup.board._id}/group/${setup.group.id}/task/${setup.task.id}/comment`
		const res = await api().post(url).set('Cookie', member.cookie).send({ txt: 'Member comment' })
		expect(res.status).toBe(200)
		return { ...setup, url, comment: res.body.comment }
	}

	it('records the logged-in user as the author', async () => {
		const { comment } = await setupWithComment()
		expect(comment.byMember._id).toBe(member.user._id)
		expect(comment.txt).toBe('Member comment')
	})

	it('only lets the author edit a comment', async () => {
		const { url, comment } = await setupWithComment()
		const edit = cookie => api().patch(`${url}/${comment.id}`).set('Cookie', cookie).send({ txt: 'Edited' })

		expect((await edit(owner.cookie)).status).toBe(403)
		expect((await edit(outsider.cookie)).status).toBe(403)
		const res = await edit(member.cookie)
		expect(res.status).toBe(200)
		expect(res.body.task.comments[0].txt).toBe('Edited')
	})

	it('lets the board owner (but not outsiders) delete someone else\'s comment', async () => {
		const { url, comment } = await setupWithComment()
		expect((await api().delete(`${url}/${comment.id}`).set('Cookie', outsider.cookie)).status).toBe(403)
		const res = await api().delete(`${url}/${comment.id}`).set('Cookie', owner.cookie)
		expect(res.status).toBe(200)
		expect(res.body.task.comments).toEqual([])
	})

	it('does not let another member delete a comment they did not write', async () => {
		const { board, url, comment } = await setupWithComment()
		const other = await signupUser({ fullname: 'Other member' })
		await addMember(board._id, other.user)
		expect((await api().delete(`${url}/${comment.id}`).set('Cookie', other.cookie)).status).toBe(403)
	})
})

describe('board messages', () => {
	it('only lets the author or the owner delete a message', async () => {
		const { board } = await boardWithMember()
		const other = await signupUser({ fullname: 'Other member' })
		await addMember(board._id, other.user)

		const msg = (await api().post(`/api/board/${board._id}/msg`).set('Cookie', member.cookie).send({ txt: 'hi' })).body
		expect(msg.by._id).toBe(member.user._id)

		const del = cookie => api().delete(`/api/board/${board._id}/msg/${msg.id}`).set('Cookie', cookie)
		expect((await del(other.cookie)).status).toBe(403)
		expect((await del(outsider.cookie)).status).toBe(403)
		expect((await del(owner.cookie)).status).toBe(200)
	})
})

describe('user routes', () => {
	it('does not let a user edit someone else\'s profile', async () => {
		const res = await api().put(`/api/user/${member.user._id}`).set('Cookie', outsider.cookie).send({ fullname: 'Hacked' })
		expect(res.status).toBe(403)
		const img = await api().put(`/api/user/${member.user._id}/img`).set('Cookie', outsider.cookie).send({ imgUrl: 'https://evil.example/x.png' })
		expect(img.status).toBe(403)
	})

	it('lets users edit their own profile, and only fullname / imgUrl', async () => {
		const res = await api()
			.put(`/api/user/${member.user._id}`)
			.set('Cookie', member.cookie)
			.send({ fullname: 'New Name', isAdmin: true, username: 'root' })
		expect(res.status).toBe(200)
		expect(res.body.fullname).toBe('New Name')
		expect(res.body.isAdmin).toBe(false)
		expect(res.body.username).toBe(member.credentials.username)
		expect(res.body).not.toHaveProperty('password')
	})

	it('lets users set and clear their own bio', async () => {
		const bio = (cookie, body) => api().put(`/api/user/${member.user._id}/bio`).set('Cookie', cookie).send(body)

		const set = await bio(member.cookie, { bio: '  Likes tidy boards  ' })
		expect(set.status).toBe(200)
		expect(set.body.bio).toBe('Likes tidy boards')
		expect(set.body).not.toHaveProperty('password')

		// Public profile field: others see it too
		const seen = await api().get(`/api/user/${member.user._id}`).set('Cookie', outsider.cookie)
		expect(seen.body.bio).toBe('Likes tidy boards')

		const cleared = await bio(member.cookie, { bio: '' })
		expect(cleared.status).toBe(200)
		expect(cleared.body.bio).toBe('')
	})

	it('rejects bio edits by others, overlong bios and extra fields', async () => {
		const bio = (cookie, body) => api().put(`/api/user/${member.user._id}/bio`).set('Cookie', cookie).send(body)
		expect((await bio(outsider.cookie, { bio: 'Hacked' })).status).toBe(403)
		expect((await bio(member.cookie, { bio: 'x'.repeat(501) })).status).toBe(400)
		expect((await bio(member.cookie, { bio: 'ok', isAdmin: true })).status).toBe(400)
		expect((await bio(member.cookie, {})).status).toBe(400)
	})

	it('shows other users only public profile fields', async () => {
		const res = await api().get(`/api/user/${member.user._id}`).set('Cookie', outsider.cookie)
		expect(res.status).toBe(200)
		expect(Object.keys(res.body).sort()).toEqual(['_id', 'fullname', 'imgUrl'])
	})

	it('answers 404 for unknown and malformed user ids', async () => {
		const unknown = await api().get(`/api/user/${new ObjectId()}`).set('Cookie', owner.cookie)
		const malformed = await api().get('/api/user/not-an-id').set('Cookie', owner.cookie)
		expect(unknown.status).toBe(404)
		expect(unknown.body).toEqual({ err: 'User not found' })
		expect(malformed.status).toBe(404)
	})

	it('only lets admins list and delete users', async () => {
		expect((await api().get('/api/user').set('Cookie', owner.cookie)).status).toBe(403)
		expect((await api().delete(`/api/user/${member.user._id}`).set('Cookie', owner.cookie)).status).toBe(403)

		expect((await api().get('/api/user').set('Cookie', adminCookie())).status).toBe(200)
		expect((await api().delete(`/api/user/${member.user._id}`).set('Cookie', adminCookie())).status).toBe(200)
		expect((await api().delete(`/api/user/${member.user._id}`).set('Cookie', adminCookie())).status).toBe(404)
	})
})
