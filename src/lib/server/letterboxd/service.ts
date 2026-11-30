import type { Community } from '../../catalog/community';
import type { AppDatabase } from '../db/connection';
import { readCache, writeCache } from '../tmdb/cache';
import { parseHistogram, parseReviews } from './parse';

export interface LetterboxdConfig {
	/** Address of Letterboxd, replaced in tests. */
	baseUrl: string;
	fetch?: typeof fetch;
	/** Waits between two requests. Replaced in tests. */
	sleep?: (milliseconds: number) => Promise<void>;
}

export type CommunityResult =
	| { ok: true; community: Community }
	| { ok: false; reason: 'not_found' | 'unavailable' | 'paused' };

/** Time what Letterboxd says of a film is kept, in milliseconds. */
const cacheTtl = 12 * 60 * 60 * 1000;
/** Time a film missing from Letterboxd or a failed read is remembered, in milliseconds. */
const missTtl = 60 * 60 * 1000;
/** Pause of every request after Letterboxd refused one, in milliseconds. */
const pauseAfterRefusal = 30 * 60 * 1000;
/** Pause between the requests about one film, to stay gentle, in milliseconds. */
const requestGap = 400;
const requestTimeout = 10_000;
/** Largest page read, in characters. */
const maxPageLength = 3_000_000;

/** Time until which no request is sent, after Letterboxd answered too many requests. */
let pausedUntil = 0;

/** Forgets a pause; for tests. */
export function resetLetterboxdPause(): void {
	pausedUntil = 0;
}

function defaultSleep(milliseconds: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

class Refused extends Error {}

async function get(config: LetterboxdConfig, path: string, redirect: RequestRedirect = 'follow') {
	const response = await (config.fetch ?? fetch)(`${config.baseUrl}${path}`, {
		redirect,
		signal: AbortSignal.timeout(requestTimeout),
		headers: { 'user-agent': 'Mozilla/5.0 (compatible; Selfboxd)', accept: 'text/html' }
	});
	if (response.status === 429 || response.status === 403) {
		const seconds = Number(response.headers.get('retry-after'));
		pausedUntil =
			Date.now() + Math.max(pauseAfterRefusal, Number.isFinite(seconds) ? seconds * 1000 : 0);
		throw new Refused();
	}
	return response;
}

async function page(config: LetterboxdConfig, path: string): Promise<string | null> {
	const response = await get(config, path);
	if (!response.ok) return null;
	const body = await response.text();
	return body.length > maxPageLength ? null : body;
}

/** Slug of the film with this TMDB identifier, from the redirect Letterboxd answers with. */
async function slugOf(config: LetterboxdConfig, tmdbId: number): Promise<string | null> {
	const response = await get(config, `/tmdb/${String(tmdbId)}/`, 'manual');
	const location = response.headers.get('location') ?? '';
	const slug = /\/film\/([a-z0-9-]{1,200})\/?$/.exec(new URL(location, config.baseUrl).pathname);
	return slug?.[1] ?? null;
}

/**
 * Ratings and reviews of a film on Letterboxd, read from its public pages and kept a while.
 * After Letterboxd refuses a request, nothing is asked for half an hour.
 */
export async function getCommunity(
	db: AppDatabase,
	config: LetterboxdConfig,
	tmdbId: number
): Promise<CommunityResult> {
	const key = `letterboxd:film:${String(tmdbId)}`;
	const cached = readCache(db, key) as Community | null | undefined;
	if (cached === null) return { ok: false, reason: 'not_found' };
	if (cached !== undefined) return { ok: true, community: cached };
	if (Date.now() < pausedUntil) return { ok: false, reason: 'paused' };

	const sleep = config.sleep ?? defaultSleep;
	try {
		const slug = await slugOf(config, tmdbId);
		if (!slug) {
			writeCache(db, key, null, missTtl);
			return { ok: false, reason: 'not_found' };
		}
		const film = `/film/${slug}/`;
		const histogram = await page(config, `/csi${film}rating-histogram/`);
		await sleep(requestGap);
		const popular = await page(config, `${film}reviews/by/activity/`);
		await sleep(requestGap);
		const recent = await page(config, `${film}reviews/by/added/`);
		const ratings = histogram ? parseHistogram(histogram) : null;
		const community: Community = {
			url: `${config.baseUrl}${film}`,
			average: ratings?.average ?? null,
			ratings: ratings?.ratings ?? Array.from({ length: 10 }, () => 0),
			popular: popular ? parseReviews(popular, config.baseUrl) : [],
			recent: recent ? parseReviews(recent, config.baseUrl) : []
		};
		writeCache(db, key, community, cacheTtl);
		return { ok: true, community };
	} catch (error) {
		return { ok: false, reason: error instanceof Refused ? 'paused' : 'unavailable' };
	}
}
