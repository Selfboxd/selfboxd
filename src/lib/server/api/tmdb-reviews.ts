import type { RequestEvent } from '@sveltejs/kit';
import type { CommunityReview } from '../../catalog/community';
import type { WorkKind } from '../../catalog/library';
import { tmdbImage } from '../../images';
import { requireUser } from '../auth/guards';
import { filmIdPattern } from '../library/resolve';
import { getTmdbContext } from '../tmdb/index';
import { getReviews } from '../tmdb/service';
import { tmdbErrorStatus } from '../tmdb/status';
import { apiError, apiJson } from './responses';

/** The latest TMDB reviews of a film or a series, shaped like the other reviews of the pages. */
export async function getTmdbReviews(
	kind: WorkKind,
	{ locals, params }: Pick<RequestEvent<{ id: string }>, 'locals' | 'params'>
): Promise<Response> {
	requireUser(locals);
	if (!filmIdPattern.test(params.id)) return apiError(404, 'not_found');
	const context = getTmdbContext();
	if (!context) return apiError(503, 'tmdb_not_configured');
	const result = await getReviews(context, kind, params.id);
	if (!result.ok) return apiError(tmdbErrorStatus(result.error), result.error);
	const reviews: CommunityReview[] = result.value.reviews.map((review) => ({
		username: review.username || review.author,
		displayName: review.author || review.username,
		rating: review.rating,
		avatar: review.avatarPath ? tmdbImage(review.avatarPath, 'w154') : null,
		likes: 0,
		comments: 0,
		text: review.text,
		spoilers: false,
		url: review.url
	}));
	return apiJson({
		reviews,
		total: result.value.total,
		url: `https://www.themoviedb.org/${kind === 'series' ? 'tv' : 'movie'}/${params.id}/reviews`
	});
}
