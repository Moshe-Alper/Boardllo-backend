import express from 'express'

import { requireAuth } from '../../middlewares/requireAuth.middleware.js'
import { log } from '../../middlewares/logger.middleware.js'
import { validate } from '../../middlewares/validate.middleware.js'
import { asyncHandler as h } from '../../services/errors.js'

import { addReview, getReviews, deleteReview } from './review.controller.js'
import { reviewParams, reviewQuery, addReviewBody } from './review.schema.js'

const router = express.Router()

router.get('/', log, validate({ query: reviewQuery }), h(getReviews))
router.post('/', log, requireAuth, validate({ body: addReviewBody }), h(addReview))
router.delete('/:id', requireAuth, validate({ params: reviewParams, notFoundMsg: 'Review not found' }), h(deleteReview))

export const reviewRoutes = router
