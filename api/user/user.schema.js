import { z } from 'zod'

import { objectIdStr, text } from '../../services/schemas.js'

export const userParams = z.object({ id: objectIdStr })

export const userQuery = z.object({
	txt: z.string().max(100).default(''),
})

// Any logged-in user may search, so require a few characters
// (no listing everyone with an empty query)
export const userSearchQuery = z.object({
	txt: z.string().trim().min(2, 'Type at least 2 characters').max(100),
}).strict()

const imgUrl = z.string().url().max(2000)

// The client sends its whole user object here (username, isAdmin, ...),
// so unknown fields are stripped rather than rejected - only these two are saved
export const updateUserBody = z.object({
	fullname: text(100, 'Full name').optional(),
	imgUrl: imgUrl.optional(),
}).refine(obj => obj.fullname !== undefined || obj.imgUrl !== undefined, { message: 'Nothing to update' })

export const updateImgBody = z.object({ imgUrl }).strict()
export const updateFullnameBody = z.object({ fullname: text(100, 'Full name') }).strict()
// An empty bio clears it
export const updateBioBody = z.object({ bio: z.string().trim().max(500, 'Bio is too long') }).strict()
