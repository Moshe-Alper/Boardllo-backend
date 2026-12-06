import { describe, it, expect, beforeEach } from 'vitest'

import { api, signupUser, createBoardWithTask, addMember, getBoardFromDb } from './helpers.js'

// owner: created the board; member: added to it; outsider: neither
let owner, member, outsider

beforeEach(async () => {
	owner = await signupUser({ fullname: 'Owner' })
	member = await signupUser({ fullname: 'Member' })
	outsider = await signupUser({ fullname: 'Outsider' })
})

const copy = (boardId, cookie, body) => api().post(`/api/board/${boardId}/copy`).set('Cookie', cookie).send(body)

// A board with labels, a background, a description, a member, an assigned + commented + watched
// task, an archived task and an archived list
async function richBoard() {
	const { board, group, task } = await createBoardWithTask(owner.cookie)
	await addMember(board._id, member.user)
	const boardUrl = `/api/board/${board._id}`
	const as = (req) => req.set('Cookie', owner.cookie)

	await as(api().patch(boardUrl)).send({
		description: 'Our plan',
		style: { background: '#0079bf' },
		labels: [{ id: 'l1', title: 'Urgent', color: '#c9372c' }],
	})
	await as(api().patch(`${boardUrl}/group/${group.id}/task/${task.id}`)).send({
		labelIds: ['l1'],
		memberIds: [String(owner.user._id), String(member.user._id)],
		watchers: [String(member.user._id)],
		checklists: [{ id: 'c1', title: 'Steps', todos: [{ id: 'td1', title: 'One', isDone: true }] }],
	})
	await as(api().post(`${boardUrl}/group/${group.id}/task/${task.id}/comment`)).send({ txt: 'Hi' })

	const archivedTask = (await as(api().post(`${boardUrl}/group/${group.id}/task`)).send({ title: 'Old task' })).body
	await as(api().patch(`${boardUrl}/group/${group.id}/task/${archivedTask.id}`)).send({ archivedAt: Date.now() })

	const archivedGroup = (await as(api().post(`${boardUrl}/group`)).send({ title: 'Old list' })).body
	await as(api().patch(`${boardUrl}/group/${archivedGroup.id}`)).send({ archivedAt: Date.now() })

	return { board, group, task }
}

describe('POST /api/board/:id/copy', () => {
	it('copies lists, cards, labels, background and description into a new board', async () => {
		const { board, group, task } = await richBoard()

		const res = await copy(board._id, owner.cookie, { title: 'Copy' })
		expect(res.status).toBe(200)
		const saved = await getBoardFromDb(res.body._id)

		expect(String(saved._id)).not.toBe(String(board._id))
		expect(saved.title).toBe('Copy')
		expect(saved.description).toBe('Our plan')
		expect(saved.style).toEqual({ background: '#0079bf' })
		expect(saved.labels).toEqual([{ id: 'l1', title: 'Urgent', color: '#c9372c' }])
		expect(saved.isStarred).toBe(false)
		expect(saved.archivedAt).toBe(null)
		expect(saved.msgs).toEqual([])
		expect(saved.copiedFrom).toEqual({ _id: String(board._id), title: board.title })

		// Archived lists and cards are left out
		expect(saved.groups.map(g => g.title)).toEqual(['To do'])
		const [copiedGroup] = saved.groups
		expect(copiedGroup.id).not.toBe(group.id)
		expect(copiedGroup.tasks.map(t => t.title)).toEqual(['First task'])

		const [copiedTask] = copiedGroup.tasks
		expect(copiedTask.id).not.toBe(task.id)
		expect(copiedTask.labelIds).toEqual(['l1'])
		expect(copiedTask.checklists).toEqual([{ id: 'c1', title: 'Steps', todos: [{ id: 'td1', title: 'One', isDone: true }] }])
		expect(copiedTask.comments).toEqual([])
		expect(copiedTask.watchers).toEqual([])
		// Only the copier stays assigned: the other member isn't on the new board
		expect(copiedTask.memberIds).toEqual([String(owner.user._id)])
	})

	it('makes the copier the only owner and member, and leaves the original alone', async () => {
		const { board } = await richBoard()
		const before = await getBoardFromDb(board._id)

		const res = await copy(board._id, member.cookie, { title: 'Mine' })
		expect(res.status).toBe(200)
		const saved = await getBoardFromDb(res.body._id)

		expect(String(saved.owner._id)).toBe(String(member.user._id))
		expect(saved.members.map(m => String(m._id))).toEqual([String(member.user._id)])
		expect(saved.groups[0].tasks[0].memberIds).toEqual([String(member.user._id)])

		expect(await getBoardFromDb(board._id)).toEqual(before)

		// The copy shows in the copier's board list, not the original owner's
		const titles = async cookie => (await api().get('/api/board').set('Cookie', cookie)).body.map(b => b.title)
		expect(await titles(member.cookie)).toContain('Mine')
		expect(await titles(owner.cookie)).not.toContain('Mine')
	})

	it('copies only the lists when keepCards is false', async () => {
		const { board } = await richBoard()
		const res = await copy(board._id, owner.cookie, { title: 'Lists only', keepCards: false })
		expect(res.status).toBe(200)
		const saved = await getBoardFromDb(res.body._id)
		expect(saved.groups.map(g => g.title)).toEqual(['To do'])
		expect(saved.groups[0].tasks).toEqual([])
	})

	it('refuses users who are not members of the board', async () => {
		const { board } = await createBoardWithTask(owner.cookie)
		const res = await copy(board._id, outsider.cookie, { title: 'Stolen' })
		expect(res.status).toBe(403)
	})

	it('needs a title, and rejects unknown fields', async () => {
		const { board } = await createBoardWithTask(owner.cookie)
		expect((await copy(board._id, owner.cookie, {})).status).toBe(400)
		expect((await copy(board._id, owner.cookie, { title: '   ' })).status).toBe(400)
		expect((await copy(board._id, owner.cookie, { title: 'X', owner: { _id: 'someone' } })).status).toBe(400)
	})
})
