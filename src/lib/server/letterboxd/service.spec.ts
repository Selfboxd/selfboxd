import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../testing/database';
import { getCommunity, resetLetterboxdPause, type LetterboxdConfig } from './service';

const fixtures = join(import.meta.dirname, '../../../../e2e/support/letterboxd');
const pages: Record<string, string> = {
	'/csi/film/blade-runner/rating-histogram/': readFileSync(
		join(fixtures, 'rating-histogram.html'),
		'utf8'
	),
	'/film/blade-runner/reviews/by/activity/': readFileSync(
		join(fixtures, 'reviews-popular.html'),
		'utf8'
	),
	'/film/blade-runner/reviews/by/added/': readFileSync(
		join(fixtures, 'reviews-recent.html'),
		'utf8'
	)
};

function fakeLetterboxd(answer?: (path: string) => Response | undefined) {
	const asked: string[] = [];
	const config: LetterboxdConfig = {
		baseUrl: 'https://letterboxd.test',
		sleep: () => Promise.resolve(),
		fetch: (input) => {
			const address =
				typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
			const path = new URL(address).pathname;
			asked.push(path);
			const special = answer?.(path);
			if (special) return Promise.resolve(special);
			if (path === '/tmdb/78/') {
				return Promise.resolve(
					new Response(null, { status: 302, headers: { location: '/film/blade-runner/' } })
				);
			}
			const body = pages[path];
			return Promise.resolve(new Response(body ?? 'missing', { status: body ? 200 : 404 }));
		}
	};
	return { config, asked };
}

describe('Letterboxd community', () => {
	let database: TestDatabase;

	beforeEach(() => {
		database = createTestDatabase();
		resetLetterboxdPause();
	});

	afterEach(() => {
		database.cleanup();
	});

	it('reads the ratings and reviews of a film once, then from the cache', async () => {
		const { config, asked } = fakeLetterboxd();
		const first = await getCommunity(database.db, config, 78);
		expect(first.ok && first.community).toMatchObject({
			url: 'https://letterboxd.test/film/blade-runner/',
			average: 8.4,
			popular: [{ username: 'ada' }, { username: 'grace' }, { username: 'linus' }],
			recent: [{ username: 'joan' }, { username: 'alan' }]
		});
		expect(asked).toHaveLength(4);

		await getCommunity(database.db, config, 78);
		expect(asked).toHaveLength(4);
	});

	it('remembers a film Letterboxd does not have', async () => {
		const { config, asked } = fakeLetterboxd((path) =>
			path === '/tmdb/5/' ? new Response(null, { status: 404 }) : undefined
		);
		expect(await getCommunity(database.db, config, 5)).toEqual({ ok: false, reason: 'not_found' });
		expect(await getCommunity(database.db, config, 5)).toEqual({ ok: false, reason: 'not_found' });
		expect(asked).toEqual(['/tmdb/5/']);
	});

	it('stops asking for a while once Letterboxd refuses', async () => {
		const { config, asked } = fakeLetterboxd((path) =>
			path.startsWith('/csi/') ? new Response('slow down', { status: 429 }) : undefined
		);
		expect(await getCommunity(database.db, config, 78)).toEqual({ ok: false, reason: 'paused' });
		const count = asked.length;
		expect(await getCommunity(database.db, config, 79)).toEqual({ ok: false, reason: 'paused' });
		expect(asked).toHaveLength(count);
	});
});
