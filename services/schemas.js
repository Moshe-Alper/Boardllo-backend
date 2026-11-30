import { z } from 'zod'

// Building blocks shared by the per-route schemas (api/*/*.schema.js)

export const objectIdStr = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id')

// Trimmed, non-empty, length-capped text
export const text = (max, label = 'Value') =>
	z.string().trim().min(1, `${label} cannot be empty`).max(max, `${label} is too long`)

// Client-generated ids: makeId() strings, or Date.now() numbers on older data
export const clientId = z.union([z.string().min(1).max(100), z.number()])

// Timestamps arrive as ISO strings (JSON-serialized Dates) or epoch ms; null clears them
export const timestamp = z.union([
	z.string().max(50).refine(s => !Number.isNaN(Date.parse(s)), 'Invalid date'),
	z.number(),
	z.null(),
])

// Object keys become Mongo field paths, so no '$' or '.' in them
const safeKey = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'Invalid key').max(50)

// Free-form style maps (coverColor, backgroundColor, backgroundImage...)
export const styleMap = z.record(safeKey, z.union([z.string().max(2000), z.number(), z.boolean(), z.null()]))

export const nonEmptyObject = obj => Object.keys(obj).length > 0
