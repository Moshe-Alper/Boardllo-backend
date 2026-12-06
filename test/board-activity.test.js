import { describe, it, expect, beforeEach } from 'vitest'

import { api, signupUser, createBoard, createBoardWithTask, addMember, getBoardFromDb } from './helpers.js'
import { MAX_ACTIVITIES } from '../api/board/board.activity.js'

let owner, member

beforeEach(async () => {
	owner = await signupUser({ fullname: 'Owner' })
	member = await signupUser({ fullname: 'Member' })
})

// The board's activity types, oldest first (they're stored newest first)
async function activityTypes(boardId) {
	const board = await getBoardFromDb(boardId)
	return (board.activities || []).map(a => a.type).reverse()
}

async function latest(boardId) {
	return (await getBoardFromDb(boardId)).activities[0]
}

const as = (cookie, req) => req.set('Cookie', cookie)

describe('board activity', () => {
	it('logs creating a board, adding a list and a card', async () => {
		const { board, group, task } = await createBoardWithTask(owner.cookie)
		expect(await activityTypes(board._id)).toEqual(['board-create', 'group-add', 'task-add'])

		const entry = await latest(board._id)
		expect(entry).toMatchObject({
			type: 'task-add',
			by: { _id: String(owner.user._id), fullname: 'Owner' },
			task: { id: task.id, title: 'First task' },
			group: { id: group.id, title: 'To do' },
		})
		expect(typeof entry.id).toBe('string')
		expect(typeof entry.createdAt).toBe('number')
	})

	it('logs only the card changes worth showing', async () => {
		const { board, group, task } = await createBoardWithTask(owner.cookie)
		await addMember(board._id, member.user)
		const taskUrl = `/api/board/${board._id}/group/${group.id}/task/${task.id}`
		const patch = body => as(owner.cookie, api().patch(taskUrl)).send(body)

		await patch({ description: 'Not logged' })
		await patch({ title: 'Renamed task' })
		await patch({ status: 'done' })
		await patch({ dueDate: '2026-12-31T00:00:00.000Z' })
		await patch({ memberIds: [String(member.user._id)] })
		await patch({ memberIds: [] })
		await patch({ archivedAt: Date.now() })
		await patch({ archivedAt: null })

		const types = (await activityTypes(board._id)).slice(3)
		expect(types).toEqual([
			'task-rename', 'task-complete', 'task-due',
			'task-member-add', 'task-member-remove',
			'task-archive', 'task-restore',
		])

		const board2 = await getBoardFromDb(board._id)
		const rename = board2.activities.find(a => a.type === 'task-rename')
		expect(rename).toMatchObject({ task: { title: 'Renamed task' }, fromTitle: 'First task' })
		const assigned = board2.activities.find(a => a.type === 'task-member-add')
		expect(assigned.member).toMatchObject({ _id: String(member.user._id), fullname: 'Member' })
	})

	it('logs moving a card to another list, but not reordering within a list', async () => {
		const { board, group, task } = await createBoardWithTask(owner.cookie)
		const other = (await as(owner.cookie, api().post(`/api/board/${board._id}/group`)).send({ title: 'Done' })).body
		const move = (toGroupId, toIndex) =>
			as(owner.cookie, api().put(`/api/board/${board._id}/task/${task.id}/move`)).send({ toGroupId, toIndex })

		await move(group.id, 0)
		expect((await latest(board._id)).type).toBe('group-add')

		await move(other.id, 0)
		expect(await latest(board._id)).toMatchObject({
			type: 'task-move',
			group: { id: group.id, title: 'To do' },
			toGroup: { id: other.id, title: 'Done' },
		})
	})

	it('logs comments with a short snippet, and board and member changes', async () => {
		const { board, group, task } = await createBoardWithTask(owner.cookie)
		const longTxt = 'x'.repeat(500)
		await as(owner.cookie, api().post(`/api/board/${board._id}/group/${group.id}/task/${task.id}/comment`)).send({ txt: longTxt })
		const comment = await latest(board._id)
		expect(comment.type).toBe('task-comment')
		expect(comment.txt.length).toBeLessThan(longTxt.length)

		await as(owner.cookie, api().patch(`/api/board/${board._id}`)).send({ title: 'New name', isStarred: true })
		expect(await latest(board._id)).toMatchObject({ type: 'board-rename', title: 'New name', fromTitle: 'Test board' })

		await as(owner.cookie, api().post(`/api/board/${board._id}/member`)).send({ userId: String(member.user._id) })
		expect(await latest(board._id)).toMatchObject({ type: 'member-add', member: { fullname: 'Member' } })

		await as(member.cookie, api().delete(`/api/board/${board._id}/member/${member.user._id}`))
		expect(await latest(board._id)).toMatchObject({ type: 'member-leave', by: { fullname: 'Member' } })
	})

	it('starts a copied board with a "copied" entry, and not the original\'s history', async () => {
		const { board } = await createBoardWithTask(owner.cookie)
		const res = await as(owner.cookie, api().post(`/api/board/${board._id}/copy`)).send({ title: 'Copy' })
		expect(await activityTypes(res.body._id)).toEqual(['board-copy'])
		expect((await latest(res.body._id)).fromTitle).toBe('Test board')
	})

	it(`keeps only the newest ${MAX_ACTIVITIES} entries`, async () => {
		const board = await createBoard(owner.cookie)
		const collection = (await import('../services/db.service.js')).dbService
		const boards = await collection.getCollection('board')
		const old = Array.from({ length: MAX_ACTIVITIES }, (_, i) => ({ id: `old${i}`, type: 'group-add' }))
		await boards.updateOne({ _id: (await getBoardFromDb(board._id))._id }, { $set: { activities: old } })

		await as(owner.cookie, api().post(`/api/board/${board._id}/group`)).send({ title: 'Newest' })
		const { activities } = await getBoardFromDb(board._id)
		expect(activities).toHaveLength(MAX_ACTIVITIES)
		expect(activities[0]).toMatchObject({ type: 'group-add', group: { title: 'Newest' } })
		expect(activities.at(-1).id).toBe(`old${MAX_ACTIVITIES - 2}`)
	})

	it('leaves the activity log out of board lists', async () => {
		await createBoardWithTask(owner.cookie)
		const res = await as(owner.cookie, api().get('/api/board'))
		expect(res.body[0]).not.toHaveProperty('activities')
	})
})
