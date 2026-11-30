import { z } from 'zod'

import { objectIdStr, text } from '../../services/schemas.js'

export const userParams = z.object({ id: objectIdStr })

export const userQuery = z.object({
	txt: z.string().max(100).default(''),
})

const imgUrl = z.string().url().max(2000)

// The client sends its whole user object here (username, isAdmin, ...),
// so unknown fields are stripped rather than rejected - only these two are saved
export const updateUserBody = z.object({
	fullname: text(100, 'Full name').optional(),
	imgUrl: imgUrl.optional(),
}).refine(obj => obj.fullname !== undefined || obj.imgUrl !== undefined, { message: 'Nothing to update' })

export const updateImgBody = z.object({ imgUrl }).strict()
export const updateFullnameBody = z.object({ fullname: text(100, 'Full name') }).strict()
