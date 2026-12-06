// Fills the demo account (default_user) with realistic boards so the app
// looks lived-in. Safe to re-run: demo teammates are upserted by username and
// boards this script created (seed: 'demo') are replaced, nothing else is touched.
//
//   npm run seed:demo          (from backend/, uses .env)

import crypto from 'crypto'
import bcrypt from 'bcrypt'
import { MongoClient } from 'mongodb'

const DEMO_USERNAME = 'default_user'
const SEED_TAG = 'demo'
const DAY = 24 * 60 * 60 * 1000
const NOW = Date.now()

// Same ids/colors the frontend uses (boardService.getDefaultLabels)
const LABELS = [
	{ id: 'l1', title: 'Done', color: 'var(--label-done)' },
	{ id: 'l2', title: 'To Do', color: 'var(--label-todo)' },
	{ id: 'l3', title: 'Critical', color: 'var(--label-critical)' },
	{ id: 'l4', title: 'Nice to do', color: 'var(--label-nice-to-do)' },
	{ id: 'l5', title: 'In Progress', color: 'var(--label-in-progress)' },
]
const L = { done: 'l1', todo: 'l2', critical: 'l3', nice: 'l4', progress: 'l5' }

// Cover colors from CoverPicker.jsx
const COVER = {
	blue: '#0052cc', lightBlue: '#00c7e5', green: '#57d9a3', yellow: '#ffc400',
	orange: '#ffab00', pink: '#f99cdb', purple: '#6554c0', lightPurple: '#8777d9',
}

const TEAMMATES = [
	{ key: 'maya', username: 'demo_maya', fullname: 'Maya Cohen', imgUrl: 'https://randomuser.me/api/portraits/women/44.jpg' },
	{ key: 'daniel', username: 'demo_daniel', fullname: 'Daniel Levi', imgUrl: 'https://randomuser.me/api/portraits/men/32.jpg' },
	{ key: 'noa', username: 'demo_noa', fullname: 'Noa Shapiro', imgUrl: 'https://randomuser.me/api/portraits/women/68.jpg' },
	{ key: 'omer', username: 'demo_omer', fullname: 'Omer Katz', imgUrl: 'https://randomuser.me/api/portraits/men/75.jpg' },
	{ key: 'sarah', username: 'demo_sarah', fullname: 'Sarah Miller', imgUrl: 'https://randomuser.me/api/portraits/women/12.jpg' },
	{ key: 'james', username: 'demo_james', fullname: 'James Carter', imgUrl: 'https://randomuser.me/api/portraits/men/46.jpg' },
]

// --- Board content ------------------------------------------------------
// Task shorthand: [title, opts]
//   labels: label keys   members: teammate keys ('me' = demo user)
//   due: days from today  done: completed   cover: COVER key
//   desc, checklist: { title: [ [todo, isDone], ... ] }, comments: [[who, txt, daysAgo]]

const BOARDS = [
	{
		title: 'Product Launch 2027', isStarred: true,
		members: ['maya', 'daniel', 'noa', 'omer', 'sarah'],
		msgs: [['maya', 'Launch date is locked for Jan 20 🚀'], ['daniel', 'Pricing page copy is ready for review']],
		groups: [
			['Backlog', [
				['Localize landing page (FR, DE, ES)', { labels: ['nice'], members: ['noa'], due: 30 }],
				['Partner co-marketing outreach', { labels: ['todo'], members: ['sarah'], due: 21 }],
				['Record product walkthrough video', { labels: ['nice'], members: ['omer'], cover: 'lightPurple' }],
			]],
			['To Do', [
				['Finalize pricing tiers', {
					labels: ['critical', 'todo'], members: ['me', 'daniel'], due: 3, cover: 'orange',
					desc: 'Decide between 3 and 4 tiers. Include annual discount and a free plan with limits.',
					checklist: { 'Pricing decisions': [['Competitor benchmark', true], ['Margin model', true], ['Exec sign-off', false]] },
					comments: [['daniel', 'Benchmark sheet is in the shared drive.', 2], ['me', 'Great, let\'s review it Thursday.', 1]],
				}],
				['Press kit & media list', { labels: ['todo'], members: ['sarah'], due: 9 }],
				['Set up launch analytics dashboard', { labels: ['todo'], members: ['omer', 'noa'], due: 7 }],
			]],
			['In Progress', [
				['Launch landing page', {
					labels: ['progress'], members: ['maya', 'noa'], due: 5, cover: 'blue',
					checklist: { 'Sections': [['Hero', true], ['Features', true], ['Testimonials', false], ['FAQ', false]] },
					comments: [['maya', 'Hero animation is live on staging 🎉', 1]],
				}],
				['Email announcement sequence', { labels: ['progress'], members: ['sarah'], due: 4 }],
				['Beta feedback summary', { labels: ['progress', 'critical'], members: ['me'], due: -1 }],
			]],
			['Review', [
				['Pricing page copy', { labels: ['progress'], members: ['daniel'], due: 1, comments: [['noa', 'Left a few suggestions on the FAQ wording.', 0]] }],
			]],
			['Done', [
				['Choose launch date', { labels: ['done'], members: ['me', 'maya'], done: true, cover: 'green' }],
				['Brand assets refresh', { labels: ['done'], members: ['noa'], done: true }],
				['Beta program (120 users)', { labels: ['done'], members: ['omer'], done: true }],
			]],
		],
	},
	{
		title: 'Website Redesign', isStarred: true,
		members: ['noa', 'maya', 'james'],
		msgs: [['noa', 'New design system tokens are merged']],
		groups: [
			['Research', [
				['User interviews (8 customers)', { labels: ['done'], members: ['noa'], done: true, checklist: { 'Interviews': [['Schedule', true], ['Run sessions', true], ['Synthesize', true]] } }],
				['Competitor site audit', { labels: ['done'], members: ['james'], done: true }],
			]],
			['Design', [
				['Homepage hi-fi mockups', { labels: ['progress'], members: ['noa', 'me'], due: 2, cover: 'purple', comments: [['me', 'Love the new hero direction!', 1]] }],
				['Design system: buttons & forms', { labels: ['progress'], members: ['noa'], due: 6 }],
				['Dark mode exploration', { labels: ['nice'], members: ['maya'] }],
			]],
			['Development', [
				['Migrate to new component library', {
					labels: ['progress', 'critical'], members: ['maya', 'james'], due: 10,
					checklist: { 'Migration': [['Header', true], ['Footer', true], ['Cards', false], ['Forms', false], ['Modals', false]] },
				}],
				['Improve Lighthouse score to 95+', { labels: ['todo'], members: ['james'], due: 14 }],
				['Blog CMS integration', { labels: ['todo'], members: ['maya'], due: 18 }],
			]],
			['QA', [
				['Cross-browser testing', { labels: ['todo'], members: ['james'], due: 12 }],
				['Accessibility audit (WCAG AA)', { labels: ['critical'], members: ['noa', 'me'], due: 8, cover: 'pink' }],
			]],
		],
	},
	{
		title: 'Mobile App – Sprint 14', isStarred: false,
		members: ['daniel', 'omer', 'james', 'maya'],
		msgs: [['omer', 'Crash rate down to 0.2% after the hotfix']],
		groups: [
			['Sprint Backlog', [
				['Offline mode for saved items', { labels: ['todo'], members: ['daniel'], due: 9 }],
				['Biometric login (Face ID)', { labels: ['nice'], members: ['james'] }],
				['Push notification preferences', { labels: ['todo'], members: ['omer'], due: 7 }],
			]],
			['In Progress', [
				['Fix Android keyboard overlap bug', {
					labels: ['critical', 'progress'], members: ['james'], due: 0, cover: 'orange',
					desc: 'Input fields get hidden behind the keyboard on Pixel devices running Android 15.',
					comments: [['james', 'Reproduced on Pixel 8. Fix is in review.', 0]],
				}],
				['New onboarding flow', {
					labels: ['progress'], members: ['daniel', 'maya'], due: 4,
					checklist: { 'Screens': [['Welcome', true], ['Permissions', true], ['Personalize', false]] },
				}],
			]],
			['Code Review', [
				['Upgrade React Native to 0.80', { labels: ['progress'], members: ['omer'], due: 2 }],
				['Image caching layer', { labels: ['progress'], members: ['daniel'], due: 3 }],
			]],
			['Done', [
				['App Store screenshots', { labels: ['done'], members: ['maya'], done: true, cover: 'green' }],
				['Crash fix: checkout screen', { labels: ['done'], members: ['james'], done: true }],
			]],
		],
	},
	{
		title: 'Marketing Campaign Q1', isStarred: true,
		members: ['sarah', 'noa', 'daniel'],
		msgs: [['sarah', 'Q1 budget approved: $45k']],
		groups: [
			['Ideas', [
				['Customer story video series', { labels: ['nice'], members: ['sarah'] }],
				['Podcast sponsorships', { labels: ['nice'], members: ['daniel'] }],
				['Referral program v2', { labels: ['todo'], members: ['me'], cover: 'yellow' }],
			]],
			['Planned', [
				['LinkedIn ads – product launch', { labels: ['todo'], members: ['sarah'], due: 11 }],
				['Webinar: "Ship faster with boards"', { labels: ['todo'], members: ['daniel', 'me'], due: 20, checklist: { 'Prep': [['Pick date', true], ['Slides', false], ['Invite list', false]] } }],
			]],
			['Running', [
				['Newsletter – January edition', { labels: ['progress'], members: ['noa'], due: 2 }],
				['Google Ads retargeting', { labels: ['progress'], members: ['sarah'], due: 15, cover: 'lightBlue', comments: [['sarah', 'CTR at 3.1% — above benchmark.', 1]] }],
			]],
			['Results', [
				['December campaign report', { labels: ['done'], members: ['daniel'], done: true }],
				['Holiday promo (+18% signups)', { labels: ['done'], members: ['sarah', 'noa'], done: true, cover: 'green' }],
			]],
		],
	},
	{
		title: 'Hiring Pipeline', isStarred: false,
		members: ['maya', 'sarah'],
		groups: [
			['Open Roles', [
				['Senior Frontend Engineer', { labels: ['critical'], members: ['me', 'maya'], cover: 'blue', desc: 'React, TypeScript, 5+ years. Hybrid, Tel Aviv.' }],
				['Product Designer', { labels: ['todo'], members: ['sarah'] }],
				['DevOps Engineer', { labels: ['nice'], members: ['maya'] }],
			]],
			['Screening', [
				['Candidate: R. Ben-David', { labels: ['progress'], members: ['sarah'], due: 1 }],
				['Candidate: L. Novak', { labels: ['progress'], members: ['sarah'], due: 2 }],
			]],
			['Interviews', [
				['Candidate: A. Gruber – tech interview', {
					labels: ['progress'], members: ['me', 'maya'], due: 3,
					checklist: { 'Loop': [['Phone screen', true], ['Tech interview', false], ['Culture fit', false]] },
					comments: [['maya', 'Strong system design answers on the screen.', 2]],
				}],
			]],
			['Offer', [
				['Candidate: E. Mizrahi – offer sent', { labels: ['done'], members: ['me'], due: 5, cover: 'green' }],
			]],
		],
	},
	{
		title: 'Customer Support Escalations', isStarred: false,
		members: ['omer', 'james', 'daniel'],
		msgs: [['omer', 'Reminder: SLA for P1 is 4 hours']],
		groups: [
			['New', [
				['Acme Corp: SSO login failing', { labels: ['critical'], members: ['omer'], due: 0, cover: 'pink' }],
				['Export to CSV missing columns', { labels: ['todo'], members: ['james'], due: 2 }],
			]],
			['Investigating', [
				['Slow board load for large workspaces', {
					labels: ['progress', 'critical'], members: ['james', 'daniel'], due: 1,
					desc: 'Boards with 500+ tasks take ~6s to load. Suspect missing index on groups.tasks.id.',
					comments: [['daniel', 'Added an index on staging — load time down to 900ms.', 0]],
				}],
				['Notifications sent twice', { labels: ['progress'], members: ['omer'], due: 3 }],
			]],
			['Waiting on Customer', [
				['Globex: billing discrepancy', { labels: ['todo'], members: ['me'], due: 4 }],
			]],
			['Resolved', [
				['Password reset email delay', { labels: ['done'], members: ['omer'], done: true }],
				['Mobile sync conflict', { labels: ['done'], members: ['james'], done: true }],
				['Timezone bug in due dates', { labels: ['done'], members: ['daniel'], done: true }],
			]],
		],
	},
	{
		title: 'Engineering Roadmap', isStarred: false,
		members: ['daniel', 'maya', 'omer', 'james', 'noa'],
		groups: [
			['Q1', [
				['Real-time collaboration (sockets)', { labels: ['progress'], members: ['daniel', 'maya'], cover: 'purple', checklist: { 'Milestones': [['Board events', true], ['Task events', true], ['Presence', false]] } }],
				['Audit log', { labels: ['todo'], members: ['omer'] }],
			]],
			['Q2', [
				['Public API v1', { labels: ['todo'], members: ['james', 'daniel'] }],
				['Board templates', { labels: ['nice'], members: ['noa'] }],
			]],
			['Q3', [
				['AI task suggestions', { labels: ['nice'], members: ['me', 'maya'], cover: 'lightPurple' }],
				['Calendar view', { labels: ['nice'], members: ['noa'] }],
			]],
			['Tech Debt', [
				['Remove legacy auth middleware', { labels: ['critical'], members: ['omer'], due: 6 }],
				['Increase test coverage to 80%', { labels: ['progress'], members: ['james'], due: 25 }],
			]],
		],
	},
	{
		title: 'Team Offsite Planning', isStarred: false,
		members: ['sarah', 'noa', 'omer'],
		msgs: [['noa', 'Voting closes Friday — Galilee is winning 🌿']],
		groups: [
			['Ideas', [
				['Cooking workshop', { labels: ['nice'], members: ['noa'] }],
				['Hackathon afternoon', { labels: ['nice'], members: ['omer'], cover: 'yellow' }],
			]],
			['Booked', [
				['Venue: Galilee retreat', { labels: ['done'], members: ['sarah'], due: 40, cover: 'green' }],
				['Bus transportation', { labels: ['done'], members: ['sarah'], due: 40 }],
			]],
			['To Arrange', [
				['Agenda & sessions', {
					labels: ['todo'], members: ['me', 'noa'], due: 14,
					checklist: { 'Agenda': [['Kickoff talk', true], ['Roadmap session', false], ['Team activity', false]] },
				}],
				['Dietary preferences survey', { labels: ['todo'], members: ['omer'], due: 7 }],
				['Swag: hoodies & stickers', { labels: ['nice'], members: ['sarah'], due: 20 }],
			]],
		],
	},
]

// --- Builders -----------------------------------------------------------

const makeId = (len = 8) => crypto.randomBytes(len).toString('base64url').slice(0, len)
const miniUser = u => ({ _id: u._id, fullname: u.fullname, imgUrl: u.imgUrl })

function buildTask([title, o = {}], users, me) {
	const userOf = key => (key === 'me' ? me : users[key])
	const createdAt = NOW - (5 + Math.floor(Math.random() * 20)) * DAY
	const dueDate = o.due === undefined ? null : _atNoon(NOW + o.due * DAY)
	const checklists = Object.entries(o.checklist || {}).map(([clTitle, todos]) => ({
		id: makeId(),
		title: clTitle,
		todos: todos.map(([txt, isDone]) => ({ id: makeId(), title: txt, isDone })),
	}))
	const comments = (o.comments || []).map(([who, txt, daysAgo]) => ({
		id: makeId(),
		txt,
		createdAt: NOW - daysAgo * DAY - Math.floor(Math.random() * 6) * 3600 * 1000,
		byMember: miniUser(userOf(who)),
	}))
	const memberIds = (o.members || []).map(k => userOf(k)._id)
	return {
		id: makeId(),
		title,
		description: o.desc || '',
		status: o.done ? 'done' : 'pending',
		priority: (o.labels || []).includes('critical') ? 'high' : 'normal',
		dueDate,
		completedAt: o.done ? NOW - 2 * DAY : null,
		checklists,
		memberIds,
		labelIds: (o.labels || []).map(k => L[k]),
		watchers: memberIds.slice(0, 1),
		style: { backgroundColor: '', coverColor: o.cover ? COVER[o.cover] : '' },
		archivedAt: null,
		comments,
		createdAt,
		byMember: miniUser(me),
	}
}

function buildBoard(spec, users, me) {
	const owner = { ...miniUser(me), isAdmin: false }
	return {
		title: spec.title,
		isStarred: spec.isStarred,
		archivedAt: null,
		style: {},
		labels: LABELS,
		owner,
		members: [owner, ...spec.members.map(k => miniUser(users[k]))],
		groups: spec.groups.map(([title, tasks]) => ({
			id: makeId(),
			title,
			archivedAt: null,
			style: {},
			isCollapsed: false,
			tasks: tasks.map(t => buildTask(t, users, me)),
		})),
		msgs: (spec.msgs || []).map(([who, txt]) => ({ id: makeId(), txt, by: miniUser(users[who]) })),
		seed: SEED_TAG,
	}
}

function _atNoon(ts) {
	const d = new Date(ts)
	d.setHours(12, 0, 0, 0)
	return d.getTime()
}

// --- Run ----------------------------------------------------------------

async function run() {
	if (!process.env.DB_URL || !process.env.DB_NAME) throw new Error('DB_URL and DB_NAME must be set (backend/.env)')
	const client = await MongoClient.connect(process.env.DB_URL)
	try {
		const db = client.db(process.env.DB_NAME)
		const userCol = db.collection('user')
		const boardCol = db.collection('board')
		const collation = { locale: 'en', strength: 2 }

		const meDoc = await userCol.findOne({ username: DEMO_USERNAME }, { collation })
		if (!meDoc) throw new Error(`User "${DEMO_USERNAME}" not found - log in as the demo user once first`)
		const me = { _id: String(meDoc._id), fullname: meDoc.fullname, imgUrl: meDoc.imgUrl }

		// Teammates: created once with a random (unusable) password, profile kept up to date
		const users = {}
		for (const { key, username, fullname, imgUrl } of TEAMMATES) {
			const password = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10)
			const res = await userCol.findOneAndUpdate(
				{ username },
				{ $set: { fullname, imgUrl }, $setOnInsert: { username, password, isAdmin: false } },
				{ upsert: true, returnDocument: 'after', collation }
			)
			users[key] = { _id: String(res._id), fullname, imgUrl }
		}

		const { deletedCount } = await boardCol.deleteMany({ seed: SEED_TAG, 'owner._id': me._id })
		const boards = BOARDS.map(spec => buildBoard(spec, users, me))
		await boardCol.insertMany(boards)

		const taskCount = boards.reduce((sum, b) => sum + b.groups.reduce((s, g) => s + g.tasks.length, 0), 0)
		console.log(`Demo user: ${me.fullname} (${me._id})`)
		console.log(`Teammates: ${Object.values(users).map(u => u.fullname).join(', ')}`)
		console.log(`Replaced ${deletedCount} old demo boards, inserted ${boards.length} boards / ${taskCount} tasks`)
	} finally {
		await client.close()
	}
}

run().catch(err => {
	console.error(err)
	process.exit(1)
})
