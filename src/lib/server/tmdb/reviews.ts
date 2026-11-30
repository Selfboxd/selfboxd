import type * as v from 'valibot';
import type { reviewsSchema } from './schemas';

/** A review written on TMDB, before its avatar becomes an address. */
export interface TmdbReview {
	author: string;
	username: string;
	/** Path of the avatar on the TMDB image host, `null` without one or for an outside picture. */
	avatarPath: string | null;
	/** Rating from 1 to 10, `null` without one. */
	rating: number | null;
	text: string;
	createdAt: string;
	url: string;
}

export interface TmdbReviews {
	reviews: TmdbReview[];
	total: number;
}

/** Reviews kept for a page, the latest first. */
const reviewLimit = 3;
/** Longest review kept, in characters. */
const reviewMaxLength = 4_000;

/** Text of a review written in Markdown, its marks removed. */
export function plainText(markdown: string): string {
	return markdown
		.replace(/\r\n?/g, '\n')
		.replace(/!\[[^\]]*\]\([^)]*\)/g, '')
		.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
		.replace(/<[^>]+>/g, '')
		.replace(/^#{1,6}\s+/gm, '')
		.replace(/^>\s?/gm, '')
		.replace(/(\*\*|__)(.+?)\1/g, '$2')
		.replace(/(\*|_)(\S(?:.*?\S)?)\1/g, '$2')
		.replace(/\n{3,}/g, '\n\n')
		.trim()
		.slice(0, reviewMaxLength);
}

export function toReviews(body: v.InferOutput<typeof reviewsSchema>): TmdbReviews {
	const reviews = body.results
		.toSorted((a, b) => b.created_at.localeCompare(a.created_at))
		.map((review) => {
			const rating = review.author_details.rating;
			const avatar = review.author_details.avatar_path;
			return {
				author: review.author.slice(0, 80),
				username: review.author_details.username.slice(0, 80),
				avatarPath: avatar && /^\/[\w.-]+$/.test(avatar) ? avatar : null,
				rating:
					rating !== null && rating >= 0.5 && rating <= 10 ? Math.max(1, Math.round(rating)) : null,
				text: plainText(review.content),
				createdAt: review.created_at,
				url: /^https:\/\/www\.themoviedb\.org\//.test(review.url) ? review.url : ''
			};
		})
		.filter((review) => review.text !== '' && review.url !== '')
		.slice(0, reviewLimit);
	return { reviews, total: body.total_results };
}
