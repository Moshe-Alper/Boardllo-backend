import { socketService } from '../../services/socket.service.js'
import { notFound } from '../../services/errors.js'
import { userService } from '../user/user.service.js'
import { reviewService } from './review.service.js'

// Params, query and body are validated in review.routes.js

export async function getReviews(req, res) {
	const reviews = await reviewService.query(req.query)
	res.send(reviews)
}

export async function deleteReview(req, res) {
	const { loggedinUser } = req
	const { id: reviewId } = req.params

	// Only the author (or an admin) can delete - otherwise nothing matches
	const deletedCount = await reviewService.remove(reviewId)
	if (deletedCount !== 1) throw notFound('Review not found')

	socketService.broadcast({ type: 'review-removed', data: reviewId, userId: loggedinUser._id })
	res.send({ msg: 'Deleted successfully' })
}

export async function addReview(req, res) {
	const { loggedinUser } = req
	const { aboutUserId, txt } = req.body

	const aboutUser = await userService.getById(aboutUserId)
	if (!aboutUser) throw notFound('User not found')

	const review = await reviewService.add({ byUserId: loggedinUser._id, aboutUserId, txt })

	// prepare the saved review for sending out
	delete aboutUser.givenReviews
	review.byUser = { _id: loggedinUser._id, fullname: loggedinUser.fullname, imgUrl: loggedinUser.imgUrl }
	review.aboutUser = { _id: aboutUser._id, fullname: aboutUser.fullname, imgUrl: aboutUser.imgUrl }
	delete review.aboutUserId
	delete review.byUserId

	socketService.broadcast({ type: 'review-added', data: review, userId: loggedinUser._id })
	socketService.emitToUser({ type: 'review-about-you', data: review, userId: aboutUser._id })

	res.send(review)
}
