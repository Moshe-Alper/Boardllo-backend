import express from 'express'

import { requireAuth, requireAdmin } from '../../middlewares/requireAuth.middleware.js'
import { requireSelfOrAdmin } from '../../middlewares/requireSelfOrAdmin.middleware.js'

import { getUser, getUsers, deleteUser, updateUser, updateUserImg, updateUserFullname } from './user.controller.js'

const router = express.Router()

router.get('/', requireAuth, requireAdmin, getUsers) // only the admin page lists users
router.get('/:id', requireAuth, getUser) // non-self, non-admin callers get public fields only
router.put('/:id', requireAuth, requireSelfOrAdmin, updateUser)
router.put('/:id/img', requireAuth, requireSelfOrAdmin, updateUserImg)
router.put('/:id/fullname', requireAuth, requireSelfOrAdmin, updateUserFullname)
router.delete('/:id', requireAuth, requireAdmin, deleteUser)

export const userRoutes = router