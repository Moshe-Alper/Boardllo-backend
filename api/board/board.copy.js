import { makeId } from '../../services/util.service.js'

// Builds a new board from an existing one, for POST /api/board/:id/copy.
// The copy belongs to `user` alone: they are its owner and only member.
//
// Copied: description, background (style) and labels, and every list that isn't archived.
// With keepCards, each list's cards that aren't archived come too, with their
// labels, checklists, dates, cover and description.
// Not copied: comments, watchers, other people assigned to cards (they aren't
// members of the copy), the board chat, archived lists and cards.
export function copyBoard(board, { title, keepCards }, user) {
	const owner = miniUser(user)
	const userId = String(user._id)
	const now = Date.now()

	const groups = (board.groups || [])
		.filter(group => !group.archivedAt)
		.map(group => ({
			..._clone(group),
			id: makeId(8),
			tasks: keepCards
				? (group.tasks || []).filter(task => !task.archivedAt).map(task => copyTask(task, userId, owner, now))
				: [],
		}))

	const copy = {
		title,
		isStarred: false,
		archivedAt: null,
		owner: user,
		members: [user],
		groups,
		msgs: [],
		copiedFrom: { _id: String(board._id), title: board.title },
	}
	if (board.description) copy.description = board.description
	if (board.style) copy.style = _clone(board.style)
	// A board without saved labels uses the defaults, and so will its copy
	if (board.labels) copy.labels = _clone(board.labels)
	return copy
}

function copyTask(task, userId, owner, now) {
	return {
		..._clone(task),
		id: makeId(8),
		comments: [],
		watchers: [],
		// Only the copier is a member of the new board
		memberIds: (task.memberIds || []).filter(id => String(id) === userId),
		byMember: owner,
		createdAt: now,
		archivedAt: null,
	}
}

function miniUser(user) {
	return { _id: user._id, fullname: user.fullname, imgUrl: user.imgUrl }
}

// Board content is plain JSON (the API only stores what its schemas accept);
// a JSON round trip also turns any ObjectId into its id string
function _clone(value) {
	return JSON.parse(JSON.stringify(value))
}
