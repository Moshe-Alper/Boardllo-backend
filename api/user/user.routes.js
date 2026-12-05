import express from 'express'

import { requireAuth, requireAdmin } from '../../middlewares/requireAuth.middleware.js'
import { requireSelfOrAdmin } from '../../middlewares/requireSelfOrAdmin.middleware.js'
import { validate } from '../../middlewares/validate.middleware.js'
import { asyncHandler as h } from '../../services/errors.js'

import { getUser, getUsers, searchUsers, deleteUser, updateUser, updateUserImg, updateUserFullname, updateUserBio } from './user.controller.js'
import { userParams, userQuery, userSearchQuery, updateUserBody, updateImgBody, updateFullnameBody, updateBioBody } from './user.schema.js'

const router = express.Router()

// A malformed :id answers 404, like an unknown one
const params = validate({ params: userParams, notFoundMsg: 'User not found' })

router.get('/', requireAuth, requireAdmin, validate({ query: userQuery }), h(getUsers)) // only the admin page lists users
router.get('/search', requireAuth, validate({ query: userSearchQuery }), h(searchUsers)) // any logged-in user; public fields only
router.get('/:id', requireAuth, params, h(getUser)) // non-self, non-admin callers get public fields only
router.put('/:id', requireAuth, params, requireSelfOrAdmin, validate({ body: updateUserBody }), h(updateUser))
router.put('/:id/img', requireAuth, params, requireSelfOrAdmin, validate({ body: updateImgBody }), h(updateUserImg))
router.put('/:id/fullname', requireAuth, params, requireSelfOrAdmin, validate({ body: updateFullnameBody }), h(updateUserFullname))
router.put('/:id/bio', requireAuth, params, requireSelfOrAdmin, validate({ body: updateBioBody }), h(updateUserBio))
router.delete('/:id', requireAuth, requireAdmin, params, h(deleteUser))

export const userRoutes = router
