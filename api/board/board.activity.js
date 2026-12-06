import { makeId } from '../../services/util.service.js'

// Board activity: a log of who did what, shown in the board menu (Activity) and on each card.
//
// Each entry is { id, type, by, createdAt, ...details }. The details are names and ids saved
// at the time (task, group, member, ...) so an entry still reads right after the card is
// renamed or deleted. The client turns entries into sentences (services/board/activity.js).
//
// The builders below are pure: they get the board as it was *before* the change, and return
// the entries for it (often none - e.g. reordering, or editing a card's description, isn't logged).

// Kept on the board, newest first
export const MAX_ACTIVITIES = 300
const MAX_COMMENT_SNIPPET = 200

export function boardCreated(user, extra = {}) {
	return [_entry(user, extra.copiedFrom ? 'board-copy' : 'board-create', extra.copiedFrom ? { fromTitle: extra.copiedFrom.title } : {})]
}

export function boardPatched(board, fields, user) {
	const entries = []
	if (fields.title !== undefined && fields.title !== board.title) {
		entries.push(_entry(user, 'board-rename', { title: fields.title, fromTitle: board.title }))
	}
	if (fields.description !== undefined && fields.description !== (board.description || '')) {
		entries.push(_entry(user, 'board-description'))
	}
	if (fields.style !== undefined && fields.style?.background !== board.style?.background) {
		entries.push(_entry(user, 'board-background'))
	}
	if (fields.labels !== undefined) entries.push(_entry(user, 'board-labels'))
	if (fields.archivedAt !== undefined && Boolean(fields.archivedAt) !== Boolean(board.archivedAt)) {
		entries.push(_entry(user, fields.archivedAt ? 'board-close' : 'board-reopen'))
	}
	return entries
}

export function groupAdded(group, user) {
	return [_entry(user, 'group-add', { group: _mini(group) })]
}

export function groupPatched(board, groupId, fields, user) {
	const group = _findGroup(board, groupId)
	if (!group) return []
	const entries = []
	if (fields.title !== undefined && fields.title !== group.title) {
		entries.push(_entry(user, 'group-rename', { group: { id: group.id, title: fields.title }, fromTitle: group.title }))
	}
	if (fields.archivedAt !== undefined && Boolean(fields.archivedAt) !== Boolean(group.archivedAt)) {
		entries.push(_entry(user, fields.archivedAt ? 'group-archive' : 'group-restore', { group: _mini(group) }))
	}
	return entries
}

export function groupRemoved(board, groupId, user) {
	const group = _findGroup(board, groupId)
	return group ? [_entry(user, 'group-remove', { group: _mini(group), taskCount: (group.tasks || []).length })] : []
}

export function taskAdded(board, groupId, task, user) {
	return [_entry(user, 'task-add', { task: _mini(task), group: _mini(_findGroup(board, groupId)) })]
}

export function taskPatched(board, groupId, taskId, fields, user) {
	const group = _findGroup(board, groupId)
	const task = group?.tasks?.find(t => t.id === taskId)
	if (!task) return []
	const base = { task: { id: task.id, title: fields.title ?? task.title }, group: _mini(group) }
	const entries = []

	if (fields.title !== undefined && fields.title !== task.title) {
		entries.push(_entry(user, 'task-rename', { ...base, fromTitle: task.title }))
	}
	if (fields.archivedAt !== undefined && Boolean(fields.archivedAt) !== Boolean(task.archivedAt)) {
		entries.push(_entry(user, fields.archivedAt ? 'task-archive' : 'task-restore', base))
	}
	if (fields.status !== undefined && (fields.status === 'done') !== (task.status === 'done')) {
		entries.push(_entry(user, fields.status === 'done' ? 'task-complete' : 'task-incomplete', base))
	}
	if (fields.dueDate !== undefined && String(fields.dueDate ?? '') !== String(task.dueDate ?? '')) {
		entries.push(_entry(user, fields.dueDate ? 'task-due' : 'task-due-remove', { ...base, dueDate: fields.dueDate || null }))
	}
	if (fields.memberIds !== undefined) {
		const before = new Set((task.memberIds || []).map(String))
		const after = new Set((fields.memberIds || []).map(String))
		for (const id of after) {
			if (!before.has(id)) entries.push(_entry(user, 'task-member-add', { ...base, member: _member(board, id) }))
		}
		for (const id of before) {
			if (!after.has(id)) entries.push(_entry(user, 'task-member-remove', { ...base, member: _member(board, id) }))
		}
	}
	return entries
}

export function taskRemoved(board, groupId, taskId, user) {
	const group = _findGroup(board, groupId)
	const task = group?.tasks?.find(t => t.id === taskId)
	return task ? [_entry(user, 'task-remove', { task: _mini(task), group: _mini(group) })] : []
}

// Only moves to another list are logged; reordering within a list isn't
export function taskMoved(board, taskId, toGroupId, user) {
	const fromGroup = (board.groups || []).find(g => (g.tasks || []).some(t => t.id === taskId))
	const toGroup = _findGroup(board, toGroupId)
	if (!fromGroup || !toGroup || fromGroup.id === toGroup.id) return []
	const task = fromGroup.tasks.find(t => t.id === taskId)
	return [_entry(user, 'task-move', { task: _mini(task), group: _mini(fromGroup), toGroup: _mini(toGroup) })]
}

export function taskCommented(board, groupId, taskId, comment, user) {
	const group = _findGroup(board, groupId)
	const task = group?.tasks?.find(t => t.id === taskId)
	if (!task) return []
	const txt = comment.txt.length > MAX_COMMENT_SNIPPET ? comment.txt.slice(0, MAX_COMMENT_SNIPPET) + '…' : comment.txt
	return [_entry(user, 'task-comment', { task: _mini(task), group: _mini(group), commentId: comment.id, txt })]
}

export function memberAdded(member, user) {
	return [_entry(user, 'member-add', { member: _miniUser(member) })]
}

export function memberRemoved(board, userId, user) {
	const isSelf = String(user._id) === String(userId)
	return [_entry(user, isSelf ? 'member-leave' : 'member-remove', { member: _member(board, userId) })]
}

function _entry(user, type, details = {}) {
	return { id: makeId(8), type, by: _miniUser(user), createdAt: Date.now(), ...details }
}

function _findGroup(board, groupId) {
	return (board?.groups || []).find(g => g.id === groupId) || null
}

function _mini(item) {
	return item ? { id: item.id, title: item.title } : null
}

function _member(board, userId) {
	const member = (board.members || []).find(m => String(m._id) === String(userId))
	return member ? _miniUser(member) : { _id: String(userId), fullname: 'a former member' }
}

function _miniUser(user) {
	return { _id: String(user._id), fullname: user.fullname, imgUrl: user.imgUrl }
}
