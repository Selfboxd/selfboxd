import { getTmdbReviews } from '#lib/server/api/tmdb-reviews.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = (event) => getTmdbReviews('series', event);
