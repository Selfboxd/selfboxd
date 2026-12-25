import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { apiSignIn, bearer, createAccount, signIn } from './support/accounts';

interface ToolAnswer {
	isError: boolean;
	text: string;
}

let nextId = 1;

async function rpc(request: APIRequestContext, key: string, method: string, params: unknown = {}) {
	const response = await request.post('/mcp', {
		headers: { ...bearer(key), accept: 'application/json, text/event-stream' },
		data: { jsonrpc: '2.0', id: nextId++, method, params }
	});
	expect(response.status()).toBe(200);
	return (await response.json()) as { result?: unknown; error?: { code: number } };
}

async function call(
	request: APIRequestContext,
	key: string,
	name: string,
	args: Record<string, unknown> = {}
): Promise<ToolAnswer> {
	const { result } = await rpc(request, key, 'tools/call', { name, arguments: args });
	const { isError, content } = result as { isError: boolean; content: { text: string }[] };
	return { isError, text: content[0]?.text ?? '' };
}

/** Creates a key on the settings page and returns its secret. */
async function createKey(page: Page, name: string, access: 'Read and change' | 'Read only') {
	await page.goto('/settings/assistant');
	await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
	await page.getByRole('radiogroup').getByText(access).click();
	await page.getByRole('button', { name: 'Create the key' }).click();
	const field = page.getByRole('textbox', { name: 'Key', exact: true });
	await expect(field).toHaveValue(/^sbxd_mcp_[\w-]{40,}$/);
	return field.inputValue();
}

test.describe('AI assistants settings', () => {
	test('create a key shown once, list it and revoke it', async ({ page, request }) => {
		await signIn(page, await createAccount(request));
		await page.goto('/settings/auth');
		await page.getByRole('link', { name: 'AI assistants' }).click();
		await expect(page).toHaveURL('/settings/assistant');
		await expect(page.getByRole('textbox', { name: 'Server address' })).toHaveValue(/\/mcp$/);
		await expect(page.getByText('No assistant is connected yet.')).toBeVisible();

		const key = await createKey(page, 'Le Chat', 'Read and change');
		const row = page.getByRole('listitem').filter({ hasText: 'Le Chat' });
		await expect(row.getByText('Read and change')).toBeVisible();
		await expect(row.getByText('Never used')).toBeVisible();
		expect((await rpc(request, key, 'ping')).result).toEqual({});

		await page.reload();
		await expect(page.getByRole('textbox', { name: 'Key', exact: true })).toHaveCount(0);
		await expect(row.getByText('Last used')).toBeVisible();

		await row.getByRole('button', { name: 'Revoke the key of Le Chat' }).click();
		await expect(page.getByText('No assistant is connected yet.')).toBeVisible();
		const refused = await request.post('/mcp', {
			headers: bearer(key),
			data: { jsonrpc: '2.0', id: 1, method: 'ping' }
		});
		expect(refused.status()).toBe(401);
	});

	test('refuse a key without a name', async ({ page, request }) => {
		await signIn(page, await createAccount(request));
		const created = await page.request.post('/settings/assistant?/create', {
			form: { name: '   ', access: 'write' },
			headers: { origin: new URL(page.url()).origin }
		});
		expect(await created.text()).toContain('assistant_name_invalid');
	});
});

test.describe('MCP endpoint', () => {
	test('answers only to an assistant key', async ({ page, request }) => {
		const account = await createAccount(request);
		const body = { jsonrpc: '2.0', id: 1, method: 'ping' };

		const anonymous = await request.post('/mcp', { data: body });
		expect(anonymous.status()).toBe(401);
		expect(anonymous.headers()['www-authenticate']).toContain('Bearer');
		expect(await anonymous.json()).toEqual({ error: 'unauthenticated' });

		const session = await apiSignIn(request, account);
		expect((await request.post('/mcp', { headers: bearer(session), data: body })).status()).toBe(
			401
		);

		await signIn(page, account);
		const key = await createKey(page, 'Le Chat', 'Read only');
		const api = await request.get('/api/v1/auth/session', { headers: bearer(key) });
		expect(api.status()).toBe(401);

		expect((await request.get('/mcp', { headers: bearer(key) })).status()).toBe(405);
		const broken = await request.post('/mcp', {
			headers: { ...bearer(key), 'content-type': 'application/json' },
			data: Buffer.from('{not json')
		});
		expect(broken.status()).toBe(400);
	});

	test('speaks the protocol: handshake, notification, tools and batches', async ({
		page,
		request
	}) => {
		await signIn(page, await createAccount(request));
		const key = await createKey(page, 'Le Chat', 'Read and change');

		const hello = await rpc(request, key, 'initialize', {
			protocolVersion: '2025-03-26',
			capabilities: {},
			clientInfo: { name: 'test', version: '1' }
		});
		expect(hello.result).toMatchObject({
			protocolVersion: '2025-03-26',
			capabilities: { tools: {} },
			serverInfo: { name: 'selfboxd' }
		});

		const notified = await request.post('/mcp', {
			headers: bearer(key),
			data: { jsonrpc: '2.0', method: 'notifications/initialized' }
		});
		expect(notified.status()).toBe(202);

		const listed = (await rpc(request, key, 'tools/list')).result as {
			tools: { name: string; inputSchema: { type: string } }[];
		};
		expect(listed.tools.map((tool) => tool.name)).toEqual(
			expect.arrayContaining(['get_account_summary', 'search_titles', 'log_viewing', 'list_diary'])
		);
		expect(listed.tools.every((tool) => tool.inputSchema.type === 'object')).toBe(true);

		const batch = await request.post('/mcp', {
			headers: bearer(key),
			data: [
				{ jsonrpc: '2.0', id: 'a', method: 'ping' },
				{ jsonrpc: '2.0', method: 'notifications/initialized' },
				{ jsonrpc: '2.0', id: 'b', method: 'nope' }
			]
		});
		expect(await batch.json()).toEqual([
			{ jsonrpc: '2.0', id: 'a', result: {} },
			{ jsonrpc: '2.0', id: 'b', error: { code: -32601, message: 'Method not found: nope' } }
		]);
	});

	test('lets an assistant find a title, log it, read it back, change it and delete it', async ({
		page,
		request
	}) => {
		const account = await createAccount(request);
		await signIn(page, account);
		const key = await createKey(page, 'Le Chat', 'Read and change');

		const summary = await call(request, key, 'get_account_summary');
		expect(JSON.parse(summary.text)).toMatchObject({
			username: account.username,
			films_watched: 0,
			diary_entries: 0
		});

		const found = await call(request, key, 'search_titles', { query: 'blade runner' });
		const { titles } = JSON.parse(found.text) as {
			titles: { title_id: string; title: string; watched: boolean }[];
		};
		expect(titles).toContainEqual(
			expect.objectContaining({ title_id: 'film:78', title: 'Blade Runner', watched: false })
		);

		const logged = await call(request, key, 'log_viewing', {
			title: 'Blade Runner',
			watched_on: '2026-03-14',
			rating_out_of_10: '9',
			liked: 'true',
			review: 'Tears in rain.',
			tags: ['Cinema', 'with friends']
		});
		expect(logged.text).not.toContain('Error:');
		const { entry } = JSON.parse(logged.text) as { entry: { entry_id: number } };
		expect(entry).toMatchObject({
			title_id: 'film:78',
			watched_on: '2026-03-14',
			rating_out_of_10: 9,
			liked: true,
			review: 'Tears in rain.',
			tags: ['cinema', 'with friends']
		});

		await page.goto('/diary');
		await expect(page.getByRole('link', { name: 'Blade Runner' }).first()).toBeVisible();

		const diary = JSON.parse(
			(await call(request, key, 'list_diary', { year: 2026, month: 3 })).text
		) as { total: number; has_more: boolean; entries: { entry_id: number }[] };
		expect(diary).toMatchObject({ total: 1, has_more: false });
		expect(diary.entries[0]?.entry_id).toBe(entry.entry_id);
		const elsewhere = await call(request, key, 'list_diary', { year: 2025 });
		expect(JSON.parse(elsewhere.text)).toMatchObject({ total: 0 });

		const details = JSON.parse(
			(await call(request, key, 'get_title', { title: 'film:78' })).text
		) as {
			user: { watched: boolean; diary: unknown[] };
		};
		expect(details).toMatchObject({ title: 'Blade Runner', year: 1982, kind: 'film' });
		expect(details.user).toMatchObject({ watched: true, rating_out_of_10: 9, diary_entries: 1 });
		expect(details.user.diary).toHaveLength(1);

		const watched = await call(request, key, 'list_watched', { min_rating_out_of_10: 8 });
		expect(JSON.parse(watched.text)).toMatchObject({
			total: 1,
			titles: [
				{
					title_id: 'film:78',
					rating_out_of_10: 9,
					liked: true,
					genres: ['Science Fiction', 'Drama', 'Thriller'],
					directors: ['Ridley Scott'],
					runtime_minutes: 118,
					times_logged: 1,
					last_watched_on: '2026-03-14'
				}
			]
		});

		const changed = await call(request, key, 'update_diary_entry', {
			entry_id: entry.entry_id,
			rating_out_of_10: 10
		});
		expect(JSON.parse(changed.text)).toMatchObject({
			entry: {
				rating_out_of_10: 10,
				review: 'Tears in rain.',
				liked: true,
				tags: ['cinema', 'with friends']
			}
		});

		const deleted = await call(request, key, 'delete_diary_entry', { entry_id: entry.entry_id });
		expect(deleted.isError).toBe(false);
		const gone = await call(request, key, 'get_diary_entry', { entry_id: entry.entry_id });
		expect(gone.isError).toBe(true);
		expect(gone.text).toContain('How to fix: Call list_diary');
	});

	test('answers questions that cross the diary, the genres, the people and the years', async ({
		page,
		request
	}) => {
		await signIn(page, await createAccount(request));
		const key = await createKey(page, 'Le Chat', 'Read and change');
		await call(request, key, 'log_viewing', {
			title: 'film:78',
			watched_on: '2026-03-14',
			rating_out_of_10: 9,
			tags: ['cinema']
		});
		await call(request, key, 'log_viewing', {
			title: 'series:1400',
			watched_on: '2025-11-02',
			rating_out_of_10: 5,
			season: 1
		});
		await call(request, key, 'set_title_status', { title: 'series:1400', rating_out_of_10: 5 });

		const titles = async (tool: string, args: Record<string, unknown>) => {
			const answer = await call(request, key, tool, args);
			expect(answer.isError).toBe(false);
			const body = JSON.parse(answer.text) as Record<string, { title_id: string }[]>;
			return (body.titles ?? body.entries ?? []).map((row) => row.title_id);
		};

		expect(await titles('list_diary', { year: 2026 })).toEqual(['film:78']);
		expect(await titles('list_diary', { year: 2026, genre: 'sci-fi' })).toEqual(['film:78']);
		expect(await titles('list_diary', { year: 2026, genre: 'Crime' })).toEqual([]);
		expect(
			await titles('list_diary', { watched_from: '2025-01-01', watched_to: '2025-12-31' })
		).toEqual(['series:1400']);
		expect(await titles('list_diary', { sort: 'oldest' })).toEqual(['series:1400', 'film:78']);
		expect(await titles('list_diary', { tag: 'cinema' })).toEqual(['film:78']);
		expect(await titles('list_diary', { title: 'Blade Runner' })).toEqual(['film:78']);

		expect(await titles('list_watched', { genre: 'Drama', sort: 'rating_low' })).toEqual([
			'series:1400',
			'film:78'
		]);
		expect(await titles('list_watched', { director: 'ridley' })).toEqual(['film:78']);
		expect(await titles('list_watched', { actor: 'Harrison Ford' })).toEqual(['film:78']);
		expect(await titles('list_watched', { released_from: 1980, released_to: 1989 })).toEqual([
			'film:78'
		]);
		expect(await titles('list_watched', { watched_in_year: 2025 })).toEqual(['series:1400']);
		expect(await titles('list_watched', { studio: 'shaw' })).toEqual(['film:78']);
		expect(await titles('list_diary', { title_contains: 'blade', limit: 1 })).toEqual(['film:78']);
		const latest = JSON.parse((await call(request, key, 'list_watched', { limit: 1 })).text) as {
			sorted_by: string;
			titles: { title_id: string; rating_in_words: string }[];
		};
		expect(latest.sorted_by).toBe('recently_watched');
		expect(latest.titles[0]?.title_id).toBe('film:78');
		expect(latest.titles[0]?.rating_in_words).toMatch(/out of/);
		expect(await titles('list_watched', { kind: 'series', min_rating_out_of_10: 8 })).toEqual([]);

		const statistics = JSON.parse((await call(request, key, 'get_statistics')).text) as {
			most_watched_genres: { name: string; count: number }[];
		};
		expect(statistics).toMatchObject({
			period: 'all time',
			titles_watched: 2,
			films_watched: 1,
			series_watched: 1,
			diary_entries: 2,
			average_rating_out_of_10: 7
		});
		expect(statistics.most_watched_genres[0]).toEqual({ name: 'Drama', count: 2 });
		const year = JSON.parse((await call(request, key, 'get_statistics', { year: 2026 })).text) as {
			most_watched_directors: unknown[];
		};
		expect(year).toMatchObject({ period: '2026', titles_watched: 1, diary_entries: 1 });
		expect(year.most_watched_directors).toEqual([{ name: 'Ridley Scott', count: 1 }]);
	});

	test('marks titles and keeps the watchlist without a diary entry', async ({ page, request }) => {
		await signIn(page, await createAccount(request));
		const key = await createKey(page, 'Le Chat', 'Read and change');

		const listed = await call(request, key, 'set_title_status', {
			title: 'series:1400',
			in_watchlist: true
		});
		expect(JSON.parse(listed.text)).toMatchObject({ kind: 'series', in_watchlist: true });
		const watchlist = JSON.parse((await call(request, key, 'list_watchlist')).text) as {
			titles: { title_id: string }[];
		};
		expect(watchlist.titles.map((title) => title.title_id)).toEqual(['series:1400']);

		const rated = await call(request, key, 'set_title_status', {
			title: 'series:1400',
			rating_out_of_10: 8
		});
		expect(JSON.parse(rated.text)).toMatchObject({
			watched: true,
			rating_out_of_10: 8,
			in_watchlist: false
		});
		const nothing = await call(request, key, 'set_title_status', { title: 'series:1400' });
		expect(nothing.isError).toBe(true);
	});

	test('reads like the public server: summary, checks, filtered statistics and watchlist', async ({
		page,
		request
	}) => {
		await signIn(page, await createAccount(request));
		const key = await createKey(page, 'Le Chat', 'Read and change');
		const json = async (name: string, args: Record<string, unknown> = {}) => {
			const answer = await call(request, key, name, args);
			expect(answer.isError, answer.text).toBe(false);
			return JSON.parse(answer.text) as Record<string, unknown>;
		};
		await json('log_viewing', { title: 'film:78', watched_on: '2026-03-14', rating_out_of_10: 9 });
		await json('set_title_status', { title: 'series:1400', in_watchlist: true });
		await json('set_favourite', { slot: 1, title: 'film:78' });

		expect(await json('get_account_summary')).toMatchObject({
			first_viewing_on: '2026-03-14',
			latest_viewing_on: '2026-03-14',
			years_with_viewings: [2026],
			favourite_titles: [{ slot: 1, title_id: 'film:78', rating_out_of_10: 9 }]
		});
		expect(
			await json('check_watched', { titles: ['Blade Runner (1982)', 'film:1400', 'Neon'] })
		).toMatchObject({
			results: [
				{ watched: true, matches: [{ title_id: 'film:78', rating_out_of_10: 9 }] },
				{ watched: false, matches: [] },
				{ watched: false }
			]
		});
		expect(await json('get_statistics', { director: 'Ridley Scott' })).toMatchObject({
			titles_watched: 1,
			average_rating_out_of_10: 9
		});
		expect(await json('get_statistics', { director: 'nobody at all' })).toMatchObject({
			titles_watched: 0
		});
		const watchlist = await json('list_watchlist', { kind: 'series', sort: 'title' });
		expect(watchlist).toMatchObject({ total: 1, titles: [{ title_id: 'series:1400' }] });
		expect(await json('list_watchlist', { kind: 'film' })).toMatchObject({ total: 0 });
		const title = await json('get_title', { title: 'film:78' });
		expect(title).toMatchObject({ user: { rating_in_words: '4.5 stars out of 5', in_lists: [] } });
		const origin = new URL(page.url()).origin;
		expect(title).toMatchObject({
			title_id: 'film:78',
			link: `${origin}/film/78`,
			poster: 'https://image.tmdb.org/t/p/w500/blade-runner-poster.jpg'
		});
		expect(title).not.toHaveProperty('poster_path');
		const watchedPoster = (await json('list_watched')) as { titles: { poster: string }[] };
		expect(watchedPoster.titles[0]?.poster).toBe(
			'https://image.tmdb.org/t/p/w500/blade-runner-poster.jpg'
		);
		const searched = await json('search_titles', { query: 'Neon Precinct' });
		expect(searched).toMatchObject({ titles: [{ link: `${origin}/series/1400` }] });
		expect(await json('check_watched', { titles: ['Solaris'] })).toMatchObject({
			results: [{ asked: 'Solaris', link: `${origin}/search?q=Solaris` }]
		});
	});

	test('creates, changes and deletes lists and favourites', async ({ page, request }) => {
		await signIn(page, await createAccount(request));
		const key = await createKey(page, 'Le Chat', 'Read and change');
		const json = async (name: string, args: Record<string, unknown> = {}) => {
			const answer = await call(request, key, name, args);
			expect(answer.isError, answer.text).toBe(false);
			return JSON.parse(answer.text) as Record<string, unknown>;
		};
		await json('log_viewing', { title: 'film:78', rating_out_of_10: 8 });

		const created = await json('create_list', {
			name: 'Neon nights',
			ranked: true,
			titles: ['film:78']
		});
		expect(created).toMatchObject({ name: 'Neon nights', ranked: true, titles: 1 });
		const listId = created.list_id;

		expect(
			await json('add_to_list', { list_id: listId, title: 'series:1400', note: 'Rain.' })
		).toMatchObject({ list: { titles: 2 } });
		expect(await json('get_list', { list_id: listId })).toMatchObject({
			titles: [
				{ position: 1, title_id: 'film:78', watched: true, rating_out_of_10: 8 },
				{ position: 2, title_id: 'series:1400', note: 'Rain.', watched: false }
			]
		});
		expect(await json('get_title', { title: 'film:78' })).toMatchObject({
			user: { in_lists: [{ list_id: listId, name: 'Neon nights' }] }
		});
		expect(
			await json('update_list', { list_id: listId, name: 'Rain', description: 'Wet films.' })
		).toMatchObject({ name: 'Rain', description: 'Wet films.' });
		expect(
			await json('remove_from_list', { list_id: listId, title: 'Neon Precinct' })
		).toMatchObject({ done: 'Removed "Neon Precinct" from "Rain".' });
		const missing = await call(request, key, 'remove_from_list', {
			list_id: listId,
			title: 'Neon Precinct'
		});
		expect(missing.text).toContain('How to fix: Call get_list');

		await json('set_favourite', { slot: 2, title: 'film:78' });
		expect(await json('set_favourite', { slot: 2 })).toMatchObject({
			favourites: [
				{ slot: 1, title: null },
				{ slot: 2, title: null },
				{ slot: 3, title: null },
				{ slot: 4, title: null }
			]
		});

		await json('delete_list', { list_id: listId });
		expect(await json('list_lists')).toMatchObject({ total: 0 });
		expect((await call(request, key, 'get_list', { list_id: listId })).text).toContain(
			'Call list_lists'
		);
	});

	test('guides the assistant when it gets something wrong', async ({ page, request }) => {
		await signIn(page, await createAccount(request));
		const key = await createKey(page, 'Le Chat', 'Read and change');

		const ambiguous = await call(request, key, 'log_viewing', { title: 'blade' });
		expect(ambiguous.isError).toBe(true);
		expect(ambiguous.text).toContain('Several titles match');
		expect(ambiguous.text).toContain('"film:78" = Blade Runner (film, 1982)');

		const unknown = await call(request, key, 'get_title', { title: 'zzz no such title' });
		expect(unknown.text).toContain('How to fix: Check the spelling');

		const stars = await call(request, key, 'log_viewing', {
			title: 'film:78',
			rating_out_of_10: 4.5
		});
		expect(stars.text).toContain('4.5 stars = 9');

		const future = await call(request, key, 'log_viewing', {
			title: 'film:78',
			watched_on: '14/03/2026'
		});
		expect(future.text).toContain('YYYY-MM-DD');

		const diary = await call(request, key, 'list_diary');
		expect(JSON.parse(diary.text)).toMatchObject({ total: 0 });
	});

	test('keeps a read-only key from changing anything', async ({ page, request }) => {
		await signIn(page, await createAccount(request));
		const key = await createKey(page, 'Reader', 'Read only');

		const listed = (await rpc(request, key, 'tools/list')).result as { tools: { name: string }[] };
		const names = listed.tools.map((tool) => tool.name);
		expect(names).toContain('list_diary');
		expect(names).toContain('check_watched');
		for (const name of ['log_viewing', 'create_list', 'delete_list', 'set_favourite']) {
			expect(names).not.toContain(name);
		}

		const refused = await call(request, key, 'log_viewing', { title: 'film:78' });
		expect(refused.isError).toBe(true);
		expect(refused.text).toContain('may only read');
		expect(JSON.parse((await call(request, key, 'list_diary')).text)).toMatchObject({ total: 0 });
	});

	test('shows an account nothing of another one', async ({ page, request, browser }) => {
		await signIn(page, await createAccount(request));
		const key = await createKey(page, 'Le Chat', 'Read and change');
		const logged = await call(request, key, 'log_viewing', { title: 'film:78' });
		const { entry } = JSON.parse(logged.text) as { entry: { entry_id: number } };

		const other = await (await browser.newContext()).newPage();
		await signIn(other, await createAccount(request));
		const otherKey = await createKey(other, 'Le Chat', 'Read and change');
		expect(JSON.parse((await call(request, otherKey, 'list_diary')).text)).toMatchObject({
			total: 0
		});
		for (const tool of ['get_diary_entry', 'update_diary_entry', 'delete_diary_entry']) {
			const answer = await call(request, otherKey, tool, { entry_id: entry.entry_id });
			expect(answer.isError).toBe(true);
		}
		expect(JSON.parse((await call(request, key, 'list_diary')).text)).toMatchObject({ total: 1 });
	});
});
