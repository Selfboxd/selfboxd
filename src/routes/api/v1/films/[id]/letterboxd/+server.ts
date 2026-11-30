import { LETTERBOXD_URL } from '$app/env/private';
import { apiError, apiJson } from '#lib/server/api/responses.js';
import { requireUser } from '#lib/server/auth/guards.js';
import { isLetterboxdCommunityOn } from '#lib/server/auth/users.js';
import { getDatabase } from '#lib/server/db/index.js';
import { filmIdPattern } from '#lib/server/library/resolve.js';
import { getCommunity } from '#lib/server/letterboxd/service.js';
import type { RequestHandler } from './$types';

/** What Letterboxd members think of a film, for accounts that turned it on. */
export const GET: RequestHandler = async ({ locals, params }) => {
	const { user } = requireUser(locals);
	if (!filmIdPattern.test(params.id)) return apiError(404, 'not_found');
	const db = getDatabase();
	if (!isLetterboxdCommunityOn(db, user.id)) return apiError(403, 'letterboxd_community_off');
	const result = await getCommunity(
		db,
		{ baseUrl: LETTERBOXD_URL.replace(/\/+$/, '') },
		Number(params.id)
	);
	if (!result.ok) return apiError(result.reason === 'not_found' ? 404 : 503, result.reason);
	return apiJson(result.community);
};
