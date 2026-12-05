import { userService } from './user.service.js'
import { boardService } from '../board/board.service.js'
import { notFound } from '../../services/errors.js'

// Params and bodies are validated in user.routes.js; errors go to the error middleware

export async function getUser(req, res) {
    const { loggedinUser } = req
    const user = await userService.getById(req.params.id)
    if (!user) throw notFound('User not found')

    // Others (e.g. a board member opening the owner's profile) only see
    // the public fields - not the login username or the user's reviews
    const isSelf = String(loggedinUser._id) === String(req.params.id)
    if (!isSelf && !loggedinUser.isAdmin) {
        const { _id, fullname, imgUrl, bio } = user
        return res.send({ _id, fullname, imgUrl, ...(bio && { bio }) })
    }
    res.send(user)
}

export async function getUsers(req, res) {
    const users = await userService.query(req.query)
    res.send(users)
}

// For any logged-in user (e.g. the board "Share" picker): public fields only
export async function searchUsers(req, res) {
    const users = await userService.search(req.query.txt)
    res.send(users)
}

export async function deleteUser(req, res) {
    const isRemoved = await userService.remove(req.params.id)
    if (!isRemoved) throw notFound('User not found')
    res.send({ msg: 'Deleted successfully' })
}

export async function updateUser(req, res) {
    // Use the authorized URL id, never an _id from the body
    const { id } = req.params
    const savedUser = await userService.update(id, req.body)
    if (!savedUser) throw notFound('User not found')
    // Boards hold a copy of each member's profile - keep it in sync
    await boardService.syncMemberProfile(id, req.body)
    res.send(savedUser)
}

export async function updateUserImg(req, res) {
    const { id } = req.params
    const { imgUrl } = req.body
    const savedUser = await userService.update(id, { imgUrl })
    if (!savedUser) throw notFound('User not found')
    // Boards hold a copy of each member's profile - update it server-side
    // (clients can no longer write a board's members list)
    await boardService.syncMemberProfile(id, { imgUrl })
    res.send(savedUser)
}

export async function updateUserFullname(req, res) {
    const { id } = req.params
    const { fullname } = req.body
    const savedUser = await userService.update(id, { fullname })
    if (!savedUser) throw notFound('User not found')
    await boardService.syncMemberProfile(id, { fullname })
    res.send(savedUser)
}

// Boards don't keep a copy of the bio, so there's nothing to sync
export async function updateUserBio(req, res) {
    const { id } = req.params
    const { bio } = req.body
    const savedUser = await userService.update(id, { bio })
    if (!savedUser) throw notFound('User not found')
    res.send(savedUser)
}
