import { describe, it, expect, beforeEach } from 'vitest'
import { ObjectId } from 'mongodb'

import { dbService } from '../services/db.service.js'
import { api, signupUser, adminCookie, createBoardWithTask, getBoardFromDb } from './helpers.js'

let group, task

// owner: created the board; member: added through the API; outsider: neither
let owner, member, outsider, board

beforeEach(async () => {
	owner = await signupUser({ fullname: 'Owner' })
	member = await signupUser({ fullname: 'Member' })
	outsider = await signupUser({ fullname: 'Outsider' })
	;({ board, group, task } = await createBoardWithTask(owner.cookie))
	const res = await addMember(owner.cookie, member.user._id)
	expect(res.status).toBe(200)
})

const addMember = (cookie, userId, boardId = board._id) =>
	api().post(`/api/board/${boardId}/member`).set('Cookie', cookie).send({ userId })

const removeMember = (cookie, userId, boardId = board._id) =>
	api().delete(`/api/board/${boardId}/member/${userId}`).set('Cookie', cookie)

async function memberIds() {
	return (await getBoardFromDb(board._id)).members.map(m => String(m._id))
}

describe('POST /api/board/:id/member', () => {
	it('lets the owner add someone, saving only their public fields', async () => {
		const res = await addMember(owner.cookie, outsider.user._id)
		expect(res.status).toBe(200)
		expect(res.body).toEqual({ _id: outsider.user._id, fullname: 'Outsider', imgUrl: outsider.user.imgUrl })

		const saved = (await getBoardFromDb(board._id)).members.find(m => String(m._id) === outsider.user._id)
		expect(Object.keys(saved).sort()).toEqual(['_id', 'fullname', 'imgUrl'])
	})

	it('gives the added user access to the board', async () => {
		expect((await api().get(`/api/board/${board._id}`).set('Cookie', outsider.cookie)).status).toBe(403)
		await addMember(owner.cookie, outsider.user._id)
		expect((await api().get(`/api/board/${board._id}`).set('Cookie', outsider.cookie)).status).toBe(200)
	})

	it('refuses members and outsiders', async () => {
		const other = await signupUser({ fullname: 'Other' })
		expect((await addMember(member.cookie, other.user._id)).status).toBe(403)
		expect((await addMember(outsider.cookie, outsider.user._id)).status).toBe(403)
		expect(await memberIds()).not.toContain(other.user._id)
		expect(await memberIds()).not.toContain(outsider.user._id)
	})

	it('lets an admin add someone', async () => {
		expect((await addMember(adminCookie(), outsider.user._id)).status).toBe(200)
		expect(await memberIds()).toContain(outsider.user._id)
	})

	it('answers 409 for someone already on the board, without duplicating them', async () => {
		expect((await addMember(owner.cookie, member.user._id)).status).toBe(409)
		expect((await addMember(owner.cookie, owner.user._id)).status).toBe(409)
		expect((await memberIds()).filter(id => id === member.user._id)).toHaveLength(1)
	})

	it('answers 404 for an unknown user and 400 for a malformed id or extra fields', async () => {
		expect((await addMember(owner.cookie, new ObjectId().toString())).status).toBe(404)
		expect((await addMember(owner.cookie, 'not-an-id')).status).toBe(400)
		const extra = await api()
			.post(`/api/board/${board._id}/member`)
			.set('Cookie', owner.cookie)
			.send({ userId: outsider.user._id, fullname: 'Fake name' })
		expect(extra.status).toBe(400)
	})

	it('answers 404 for a board that does not exist', async () => {
		expect((await addMember(owner.cookie, outsider.user._id, new ObjectId().toString())).status).toBe(404)
	})
})

describe('DELETE /api/board/:id/member/:userId', () => {
	it('lets the owner remove a member, who then gets 403 on the board', async () => {
		const res = await removeMember(owner.cookie, member.user._id)
		expect(res.status).toBe(200)
		expect(await memberIds()).not.toContain(member.user._id)

		expect((await api().get(`/api/board/${board._id}`).set('Cookie', member.cookie)).status).toBe(403)
		expect((await api().patch(`/api/board/${board._id}`).set('Cookie', member.cookie).send({ title: 'x' })).status).toBe(403)
		expect((await api().post(`/api/board/${board._id}/msg`).set('Cookie', member.cookie).send({ txt: 'hi' })).status).toBe(403)
		const list = await api().get('/api/board').set('Cookie', member.cookie)
		expect(list.body.map(b => b._id)).not.toContain(board._id)
	})

	it('lets a member remove themselves (leave the board)', async () => {
		expect((await removeMember(member.cookie, member.user._id)).status).toBe(200)
		expect(await memberIds()).not.toContain(member.user._id)
		expect((await api().get(`/api/board/${board._id}`).set('Cookie', member.cookie)).status).toBe(403)
	})

	it('does not let a member remove someone else', async () => {
		const other = await signupUser({ fullname: 'Other' })
		await addMember(owner.cookie, other.user._id)

		expect((await removeMember(member.cookie, other.user._id)).status).toBe(403)
		expect((await removeMember(member.cookie, owner.user._id)).status).toBe(403)
		expect(await memberIds()).toEqual(expect.arrayContaining([other.user._id, owner.user._id]))
	})

	it('does not let outsiders remove anyone', async () => {
		expect((await removeMember(outsider.cookie, member.user._id)).status).toBe(403)
		expect((await removeMember(outsider.cookie, outsider.user._id)).status).toBe(403)
		expect(await memberIds()).toContain(member.user._id)
	})

	it('never removes the owner, not even by themselves or an admin', async () => {
		expect((await removeMember(owner.cookie, owner.user._id)).status).toBe(400)
		expect((await removeMember(adminCookie(), owner.user._id)).status).toBe(400)
		expect(await memberIds()).toContain(owner.user._id)
	})

	it('lets an admin remove a member', async () => {
		expect((await removeMember(adminCookie(), member.user._id)).status).toBe(200)
		expect(await memberIds()).not.toContain(member.user._id)
	})

	it('takes the removed member off task assignments and watchers, leaving others', async () => {
		const other = await signupUser({ fullname: 'Other' })
		await addMember(owner.cookie, other.user._id)
		const taskUrl = `/api/board/${board._id}/group/${group.id}/task/${task.id}`
		const both = [member.user._id, other.user._id]
		await api().patch(taskUrl).set('Cookie', owner.cookie).send({ memberIds: both, watchers: both })
		// Older data: a group with no tasks array, and a task with no memberIds / watchers.
		// They must not break the update, and missing fields must stay missing.
		const collection = await dbService.getCollection('board')
		await collection.updateOne(
			{ _id: ObjectId.createFromHexString(board._id) },
			{ $push: { groups: { $each: [{ id: 'old-empty', title: 'Old' }, { id: 'old', title: 'Old', tasks: [{ id: 'old-task', title: 'x' }] }] } } }
		)

		expect((await removeMember(owner.cookie, member.user._id)).status).toBe(200)

		const saved = await getBoardFromDb(board._id)
		const savedTask = saved.groups.find(g => g.id === group.id).tasks.find(t => t.id === task.id)
		expect(savedTask.memberIds).toEqual([other.user._id])
		expect(savedTask.watchers).toEqual([other.user._id])
		expect(savedTask.title).toBe(task.title)
		expect(saved.groups.find(g => g.id === 'old-empty')).toEqual({ id: 'old-empty', title: 'Old' })
		expect(saved.groups.find(g => g.id === 'old').tasks).toEqual([{ id: 'old-task', title: 'x' }])
		expect(saved.members.map(m => String(m._id))).toEqual([owner.user._id, other.user._id])
	})

	it('answers 404 for someone who is not a member', async () => {
		expect((await removeMember(owner.cookie, outsider.user._id)).status).toBe(404)
		expect((await removeMember(owner.cookie, 'not-an-id')).status).toBe(404)
	})

	it('lets a removed member be added back', async () => {
		await removeMember(owner.cookie, member.user._id)
		expect((await addMember(owner.cookie, member.user._id)).status).toBe(200)
		expect((await api().get(`/api/board/${board._id}`).set('Cookie', member.cookie)).status).toBe(200)
	})
})

describe('GET /api/user/search', () => {
	const search = (cookie, txt) => api().get('/api/user/search').query({ txt }).set('Cookie', cookie)

	it('lets any logged-in user find people by name, with public fields only', async () => {
		const res = await search(outsider.cookie, 'memb')
		expect(res.status).toBe(200)
		expect(res.body).toEqual([{ _id: member.user._id, fullname: 'Member', imgUrl: member.user.imgUrl }])
	})

	it('does not match login usernames', async () => {
		const res = await search(outsider.cookie, member.credentials.username)
		expect(res.body).toEqual([])
	})

	it('treats the search text as text, not a regex', async () => {
		const res = await search(outsider.cookie, '.*')
		expect(res.status).toBe(200)
		expect(res.body).toEqual([])
	})

	it('requires a login and at least 2 characters', async () => {
		expect((await api().get('/api/user/search').query({ txt: 'memb' })).status).toBe(401)
		expect((await search(outsider.cookie, 'm')).status).toBe(400)
		expect((await search(outsider.cookie, '')).status).toBe(400)
	})
})
