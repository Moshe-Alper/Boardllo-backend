import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'

import { api, signupUser, createBoardWithTask, getBoardFromDb } from './helpers.js'
import { boardService } from '../api/board/board.service.js'

let user, board, group, task

beforeEach(async () => {
	user = await signupUser()
	;({ board, group, task } = await createBoardWithTask(user.cookie))
})

afterEach(() => {
	vi.restoreAllMocks()
})

const taskUrl = () => `/api/board/${board._id}/group/${group.id}/task`

describe('request body validation', () => {
	it('rejects an empty task title', async () => {
		const res = await api().post(taskUrl()).set('Cookie', user.cookie).send({ title: '   ' })
		expect(res.status).toBe(400)
		expect(res.body.details[0]).toMatchObject({ path: 'body.title', message: 'Task title cannot be empty' })
	})

	it('trims text fields before saving', async () => {
		const res = await api().post(taskUrl()).set('Cookie', user.cookie).send({ title: '  Padded  ' })
		expect(res.status).toBe(200)
		expect(res.body.title).toBe('Padded')
	})

	it('rejects unknown task fields, including Mongo operators and dotted paths', async () => {
		for (const body of [{ $set: { title: 'x' } }, { 'style.coverColor': 'red' }, { isAdmin: true }]) {
			const res = await api().patch(`${taskUrl()}/${task.id}`).set('Cookie', user.cookie).send(body)
			expect(res.status).toBe(400)
		}
	})

	it('rejects wrong types', async () => {
		const cases = [
			{ labelIds: 'l1' },
			{ checklists: [{ title: 'no id', todos: [] }] },
			{ dueDate: 'not a date' },
			{ watchers: [{ $gt: '' }] },
		]
		for (const body of cases) {
			const res = await api().patch(`${taskUrl()}/${task.id}`).set('Cookie', user.cookie).send(body)
			expect(res.status, JSON.stringify(body)).toBe(400)
		}
	})

	it('accepts the fields the task details screen sends', async () => {
		const res = await api()
			.patch(`${taskUrl()}/${task.id}`)
			.set('Cookie', user.cookie)
			.send({
				description: 'Some text',
				status: 'done',
				completedAt: new Date().toISOString(),
				dueDate: new Date().toISOString(),
				labelIds: ['l1', 'l3'],
				memberIds: [user.user._id],
				watchers: [user.user._id],
				style: { coverColor: '#0052cc' },
				checklists: [{ id: 'c1', title: 'Checklist', todos: [{ id: 1700000000000, title: 'Item', isDone: false }] }],
			})
		expect(res.status).toBe(200)
		expect(res.body.checklists[0].todos[0].id).toBe(1700000000000)
	})

	it('drops null ids left in older data instead of rejecting the save', async () => {
		const res = await api()
			.patch(`${taskUrl()}/${task.id}`)
			.set('Cookie', user.cookie)
			.send({ watchers: [null, user.user._id] })
		expect(res.status).toBe(200)
		expect(res.body.watchers).toEqual([user.user._id])
	})

	it('strips unknown keys inside nested objects so they never reach Mongo', async () => {
		const res = await api()
			.patch(`${taskUrl()}/${task.id}`)
			.set('Cookie', user.cookie)
			.send({ checklists: [{ id: 'c1', title: 'C', todos: [], extra: 'dropped' }] })
		expect(res.status).toBe(200)
		expect(res.body.checklists[0]).not.toHaveProperty('extra')
	})

	it('rejects keys in style maps that would become Mongo paths', async () => {
		const res = await api()
			.patch(`${taskUrl()}/${task.id}`)
			.set('Cookie', user.cookie)
			.send({ style: { $where: 'x' } })
		expect(res.status).toBe(400)
	})

	it('rejects an empty update', async () => {
		const res = await api().patch(`${taskUrl()}/${task.id}`).set('Cookie', user.cookie).send({})
		expect(res.status).toBe(400)
		expect(res.body.details[0].message).toBe('Nothing to update')
	})

	it('rejects invalid move indexes', async () => {
		for (const toIndex of [-1, 1.5, '0', null]) {
			const res = await api()
				.put(`/api/board/${board._id}/group/${group.id}/move`)
				.set('Cookie', user.cookie)
				.send({ toIndex })
			expect(res.status).toBe(400)
		}
	})

	it('does not let a new board be created with groups or messages from the client', async () => {
		const res = await api()
			.post('/api/board')
			.set('Cookie', user.cookie)
			.send({ title: 'B', groups: [{ id: 'g', tasks: [] }], msgs: [{ txt: 'x' }] })
		expect(res.status).toBe(400)
	})

	it('rejects an empty comment', async () => {
		const res = await api().post(`${taskUrl()}/${task.id}/comment`).set('Cookie', user.cookie).send({ txt: '' })
		expect(res.status).toBe(400)
	})

	it('leaves the board untouched when validation fails', async () => {
		const before = await getBoardFromDb(board._id)
		await api().patch(`/api/board/${board._id}`).set('Cookie', user.cookie).send({ title: '', isStarred: 'yes' })
		const after = await getBoardFromDb(board._id)
		expect(after).toEqual(before)
	})
})

describe('query validation', () => {
	it('treats search text literally, not as a regex', async () => {
		const res = await api().get('/api/board').query({ txt: '(unclosed[' }).set('Cookie', user.cookie)
		expect(res.status).toBe(200)
		expect(res.body).toEqual([])
	})

	it('rejects sorting by an arbitrary field', async () => {
		const res = await api().get('/api/board').query({ sortField: 'owner.password' }).set('Cookie', user.cookie)
		expect(res.status).toBe(400)
	})

	it('accepts the default filter the frontend sends', async () => {
		const res = await api()
			.get('/api/board')
			.query({ txt: '', archivedAt: '', sortField: '', sortDir: '' })
			.set('Cookie', user.cookie)
		expect(res.status).toBe(200)
		expect(res.body).toHaveLength(1)
	})
})

describe('error middleware', () => {
	it('answers 400 JSON for malformed JSON bodies', async () => {
		const res = await api()
			.patch(`/api/board/${board._id}`)
			.set('Cookie', user.cookie)
			.set('Content-Type', 'application/json')
			.send('{"title": ')
		expect(res.status).toBe(400)
		expect(res.headers['content-type']).toMatch(/json/)
		expect(res.body).toHaveProperty('err')
	})

	it('answers 500 without leaking internals when something unexpected fails', async () => {
		vi.spyOn(boardService, 'query').mockRejectedValue(new Error('connection to db-host:27017 refused'))
		const res = await api().get('/api/board').set('Cookie', user.cookie)
		expect(res.status).toBe(500)
		expect(res.body).toEqual({ err: 'Internal server error' })
	})

	it('answers JSON 404 for unknown API routes instead of the SPA page', async () => {
		const res = await api().get('/api/nope')
		expect(res.status).toBe(404)
		expect(res.body).toEqual({ err: 'Not found' })
	})
})
