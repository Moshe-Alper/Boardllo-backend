import { z } from 'zod'

import { objectIdStr, text, clientId, timestamp, styleMap, nonEmptyObject } from '../../services/schemas.js'

// Top-level bodies are .strict(): an unexpected field is a 400, not silently
// saved. Nested objects strip unknown keys (zod's default), so nothing the
// schema doesn't describe reaches Mongo.
// (The board id in the URL is checked by requireBoardMember, which answers 404.)

const NOTHING_TO_UPDATE = { message: 'Nothing to update' }

// --- Query ----------------------------------------------------------------

const SORT_FIELDS = ['title', 'isStarred', 'archivedAt', '_id']

export const boardQuery = z.object({
	txt: z.string().max(100).default(''),
	sortField: z.union([z.enum(SORT_FIELDS), z.literal('')]).default(''),
	sortDir: z.union([z.literal(''), z.coerce.number().pipe(z.union([z.literal(1), z.literal(-1)]))])
		.default(1)
		.transform(dir => dir || 1),
	pageIdx: z.coerce.number().int().min(0).optional(),
})

// --- Board ----------------------------------------------------------------

const label = z.object({
	id: z.string().min(1).max(50),
	title: z.string().max(100).default(''),
	color: z.string().max(100),
})

const boardFields = {
	title: text(200, 'Title'),
	// May be empty, to clear it
	description: z.string().trim().max(5000, 'Description is too long'),
	isStarred: z.boolean(),
	archivedAt: timestamp,
	style: styleMap,
	labels: z.array(label).max(100),
}

export const addBoardBody = z.object({
	...boardFields,
	title: boardFields.title.default('New Board'),
	archivedAt: boardFields.archivedAt.default(null),
	isStarred: boardFields.isStarred.default(false),
}).partial({ style: true, labels: true, description: true }).strict()

export const patchBoardBody = z.object(boardFields).partial().strict().refine(nonEmptyObject, NOTHING_TO_UPDATE)

// POST /:id/copy - the new board's title, and whether to bring the cards along (not just the lists)
export const copyBoardBody = z.object({
	title: boardFields.title,
	keepCards: z.boolean().default(true),
}).strict()

// --- Group ----------------------------------------------------------------

const groupFields = {
	title: text(200, 'Group title'),
	archivedAt: timestamp,
	style: styleMap,
	isCollapsed: z.boolean(),
}

export const addGroupBody = z.object(groupFields).partial().required({ title: true }).strict()
export const patchGroupBody = z.object(groupFields).partial().strict().refine(nonEmptyObject, NOTHING_TO_UPDATE)

export const moveGroupBody = z.object({
	toIndex: z.number().int().min(0),
}).strict()

// --- Task -----------------------------------------------------------------

// Set by the server only. Clients that send them (e.g. a whole task object)
// have them dropped rather than rejected.
const PROTECTED_TASK_FIELDS = ['id', 'comments', 'byMember', 'createdAt']

const todo = z.object({
	id: clientId,
	title: z.string().max(1000),
	isDone: z.boolean().default(false),
})

const checklist = z.object({
	id: clientId,
	title: z.string().max(500),
	todos: z.array(todo).max(500).default([]),
})

// Older tasks can hold null entries (e.g. watchers added while logged out);
// accept and drop them so those tasks can still be saved
const userIds = z.array(z.string().min(1).max(100).nullable()).max(200)
	.transform(ids => ids.filter(id => id !== null))

const taskFields = {
	title: text(500, 'Task title'),
	description: z.string().max(20_000),
	status: z.string().max(50),
	priority: z.string().max(50),
	dueDate: timestamp,
	completedAt: timestamp,
	archivedAt: timestamp,
	checklists: z.array(checklist).max(50),
	memberIds: userIds,
	labelIds: z.array(z.string().min(1).max(50)).max(100),
	watchers: userIds,
	style: styleMap,
}

function omitProtected(body) {
	if (!body || typeof body !== 'object' || Array.isArray(body)) return body
	const res = { ...body }
	for (const key of PROTECTED_TASK_FIELDS) delete res[key]
	return res
}

export const addTaskBody = z.preprocess(
	omitProtected,
	z.object(taskFields).partial().required({ title: true }).strict()
)

export const patchTaskBody = z.preprocess(
	omitProtected,
	z.object(taskFields).partial().strict().refine(nonEmptyObject, NOTHING_TO_UPDATE)
)

export const moveTaskBody = z.object({
	toGroupId: z.string().min(1).max(100),
	toIndex: z.number().int().min(0),
}).strict()

// --- Comments & messages --------------------------------------------------

export const commentBody = z.object({ txt: text(5000, 'Comment') }).strict()
export const msgBody = z.object({ txt: text(2000, 'Message') }).strict()

// --- Members --------------------------------------------------------------

export const addMemberBody = z.object({ userId: objectIdStr }).strict()
