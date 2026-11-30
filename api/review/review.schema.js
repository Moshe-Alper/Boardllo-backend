import { z } from 'zod'

import { objectIdStr, text } from '../../services/schemas.js'

export const reviewParams = z.object({ id: objectIdStr })

export const reviewQuery = z.object({
	byUserId: objectIdStr.optional(),
})

export const addReviewBody = z.object({
	aboutUserId: objectIdStr,
	txt: text(2000, 'Review'),
}).strict()
