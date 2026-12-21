import {
	ratingMax,
	ratingMin,
	reviewMaxLength,
	seasonMax,
	seriesStatuses,
	workKinds,
	type DiaryEntry,
	type Work,
	type WorkKind
} from '../../catalog/library';
import type { User } from '../auth/users';
import { getDatabase } from '../db/index';
import {
	createDiaryEntry,
	deleteDiaryEntry,
	getDiaryEntry,
	listDiaryEntries,
	updateDiaryEntry,
	type DiaryEntryInput
} from '../library/diary';
import { parseTags, parseViewingDate } from '../library/input';
import { readFacts } from '../library/facts';
import { getList, listLists } from '../library/lists';
import { ensureAccountFacts } from '../library/stats';
import { emptyWorkState, getWorkState, setLiked, setRating, setWatched } from '../library/states';
import { listWatched } from '../library/watched';
import { addToWatchlist, deleteFromWatchlist, listWatchlist } from '../library/watchlist';
import { findWork } from '../library/works';
import { getTmdbContext } from '../tmdb/index';
import {
	choiceArgument,
	flagArgument,
	integerArgument,
	requiredText,
	tagsArgument,
	textArgument,
	ToolError,
	type ToolArguments
} from './arguments';
import {
	diarySorts,
	inPeriod,
	matchesFilters,
	readTitleFilters,
	showEntry,
	showWatched,
	sortDiary,
	sortWatched,
	summarize,
	titleFilterProperties,
	watchedSorts,
	type DiaryRow,
	type TitleFacts,
	type WatchedRow
} from './query';
import {
	describeSearchResult,
	describeWork,
	resolveTitle,
	searchTitles,
	storeTitle,
	titleId
} from './titles';

/** JSON Schema of the arguments of a tool, kept flat so that every model can fill it. */
interface InputSchema {
	type: 'object';
	properties: Record<string, Record<string, unknown>>;
	required: string[];
	additionalProperties: false;
}

export interface Tool {
	name: string;
	/** Short name shown to people. */
	title: string;
	description: string;
	inputSchema: InputSchema;
	/** Whether the tool changes the library. */
	writes: boolean;
	/** Whether the tool removes something the account wrote. */
	destructive?: boolean;
	run: (args: ToolArguments, user: User) => unknown;
}

const pageSizeDefault = 20;
const pageSizeMax = 50;
function schema(properties: InputSchema['properties'], required: string[] = []): InputSchema {
	return { type: 'object', properties, required, additionalProperties: false };
}

const titleProperty = {
	type: 'string',
	description:
		'The film or series. Best: its id from search_titles, such as "film:78" or "series:1400". Also accepted: its exact name, such as "Blade Runner".'
};
const yearProperty = {
	type: 'integer',
	description:
		'Release year of the title, such as 1982. Only useful when "title" is a name shared by several titles.'
};
const ratingProperty = {
	type: 'integer',
	minimum: ratingMin,
	maximum: ratingMax,
	description:
		'Rating as a whole number from 1 (worst) to 10 (best). Convert stars by doubling: 5 stars = 10, 4.5 stars = 9, 4 stars = 8, 3 stars = 6, half a star = 1.'
};
const limitProperty = {
	type: 'integer',
	minimum: 1,
	maximum: pageSizeMax,
	description: `How many results to return, from 1 to ${String(pageSizeMax)}. Default ${String(pageSizeDefault)}.`
};
const offsetProperty = {
	type: 'integer',
	minimum: 0,
	description:
		'How many results to skip. Default 0. To read the next page, send the "next_offset" of the previous answer.'
};

/** Cuts a list into the page an assistant asked for, telling it how to read on. */
function page<Item>(items: Item[], args: ToolArguments, key: string) {
	const limit = integerArgument(args, 'limit', { min: 1, max: pageSizeMax }) ?? pageSizeDefault;
	const offset = integerArgument(args, 'offset', { min: 0, max: 1_000_000 }) ?? 0;
	const shown = items.slice(offset, offset + limit);
	const hasMore = offset + shown.length < items.length;
	return {
		total: items.length,
		returned: shown.length,
		has_more: hasMore,
		next_offset: hasMore ? offset + shown.length : null,
		[key]: shown
	};
}

const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });

function countryName(code: string): string {
	try {
		return countryNames.of(code) ?? code;
	} catch {
		return code;
	}
}

/** The watched titles and the diary of an account, each title with its facts. */
async function loadLibrary(userId: number): Promise<{ watched: WatchedRow[]; diary: DiaryRow[] }> {
	const db = getDatabase();
	const context = getTmdbContext();
	if (context) await ensureAccountFacts(db, context, userId);
	const watched = listWatched(db, userId);
	const entries = listDiaryEntries(db, userId);
	const facts = readFacts(db, [
		...new Set([...watched.map((item) => item.work.id), ...entries.map((entry) => entry.work.id)])
	]);
	const describe = (work: Work): TitleFacts => {
		const known = facts.get(work.id);
		return {
			...describeWork(work),
			genres: known?.genres ?? [],
			directors: known?.directors.map((person) => person.name) ?? [],
			cast: known?.cast.map((person) => person.name) ?? [],
			countries: known?.countries.map(countryName) ?? [],
			studios: known?.studios.map((studio) => studio.name) ?? [],
			runtime_minutes: known?.runtime ?? null
		};
	};
	const days = new Map<number, string[]>();
	const reviews = new Map<number, string>();
	for (const entry of entries) {
		days.set(entry.work.id, [...(days.get(entry.work.id) ?? []), entry.watchedOn]);
		if (entry.review !== '' && !reviews.has(entry.work.id)) {
			reviews.set(entry.work.id, entry.review);
		}
	}
	return {
		watched: watched.map((item) => {
			const watchedOn = days.get(item.work.id) ?? [];
			return {
				...describe(item.work),
				rating_out_of_10: item.rating,
				liked: item.liked,
				times_logged: watchedOn.length,
				last_watched_on: watchedOn.toSorted().at(-1) ?? null,
				latest_review: reviews.get(item.work.id) ?? '',
				watchedOn
			};
		}),
		diary: entries.map((entry) => ({ ...describe(entry.work), ...entryFields(entry) }))
	};
}

function entryFields(entry: DiaryEntry) {
	return {
		entry_id: entry.id,
		watched_on: entry.watchedOn,
		season: entry.season,
		rating_out_of_10: entry.rating,
		liked: entry.liked,
		rewatch: entry.rewatch,
		review: entry.review,
		contains_spoilers: entry.containsSpoilers,
		tags: entry.tags
	};
}

/** One diary entry as assistants read it, with its whole review. */
function describeEntry(entry: DiaryEntry) {
	return { ...describeWork(entry.work), ...entryFields(entry) };
}

function describeState(userId: number, kind: WorkKind, id: number | string) {
	const db = getDatabase();
	const work = findWork(db, kind, String(id));
	const state = work ? getWorkState(db, userId, work.id) : emptyWorkState;
	return {
		watched: state.watched,
		rating_out_of_10: state.rating,
		liked: state.liked,
		in_watchlist: state.inWatchlist,
		diary_entries: state.logCount,
		...(kind === 'series' ? { series_status: state.status } : {})
	};
}

function today(): string {
	return new Date().toISOString().slice(0, 10);
}

function readDate(args: ToolArguments): string | undefined {
	const value = textArgument(args, 'watched_on');
	if (value === undefined) return undefined;
	const date = parseViewingDate(value.toLowerCase() === 'today' ? today() : value);
	if (!date) {
		throw new ToolError(
			`"watched_on" is not a valid day: "${value}".`,
			`Send "watched_on" as YYYY-MM-DD, such as "${today()}", not in the future. Leave it out for today.`
		);
	}
	return date;
}

/** Reads a day that bounds a period, which may lie anywhere in time. */
function readDay(args: ToolArguments, name: string): string | undefined {
	const value = textArgument(args, name);
	if (value === undefined) return undefined;
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
		throw new ToolError(
			`"${name}" is not a valid day: "${value}".`,
			`Send "${name}" as YYYY-MM-DD, such as "${today()}".`
		);
	}
	return value;
}

/** Reads a rating; 0 means no rating. */
function readRating(args: ToolArguments): number | null | undefined {
	const value = args.rating_out_of_10;
	if (typeof value === 'number' && !Number.isInteger(value)) {
		throw new ToolError(
			'"rating_out_of_10" must be a whole number.',
			'Ratings go from 1 to 10. Double a rating in stars: 4.5 stars = 9.'
		);
	}
	const rating = integerArgument(args, 'rating_out_of_10', { min: 0, max: ratingMax });
	return rating === 0 ? null : rating;
}

function readReview(args: ToolArguments): string | undefined {
	const value = args.review;
	if (value === undefined || value === null) return undefined;
	if (typeof value !== 'string') {
		throw new ToolError('"review" must be text.', 'Send "review" as a string.');
	}
	if (value.trim().length > reviewMaxLength) {
		throw new ToolError(
			`"review" is too long.`,
			`Shorten "review" to ${String(reviewMaxLength)} characters at most.`
		);
	}
	return value.trim();
}

function readSeason(args: ToolArguments, kind: WorkKind): number | null | undefined {
	const season = integerArgument(args, 'season', { min: 0, max: seasonMax });
	if (season !== undefined && kind === 'film') {
		throw new ToolError('A film has no season.', 'Call the tool again without "season".');
	}
	return season;
}

function entryOf(userId: number, args: ToolArguments): DiaryEntry {
	const id = integerArgument(args, 'entry_id', { min: 1, max: Number.MAX_SAFE_INTEGER });
	if (id === undefined) {
		throw new ToolError(
			'"entry_id" is missing.',
			'Call list_diary to find the "entry_id" of the diary entry.'
		);
	}
	const entry = getDiaryEntry(getDatabase(), userId, id);
	if (!entry) {
		throw new ToolError(
			`No diary entry has the id ${String(id)}.`,
			'Call list_diary to find the right "entry_id".'
		);
	}
	return entry;
}

const kindChoices = ['any', ...workKinds] as const;

export const tools: Tool[] = [
	{
		name: 'get_account_summary',
		title: 'Account summary',
		description:
			'Start here. Returns who the account belongs to, the date of today, how ratings work and how many films, series, diary entries, watchlist titles and lists the account has. Takes no arguments.',
		inputSchema: schema({}),
		writes: false,
		run: (_args, user) => {
			const db = getDatabase();
			const watched = listWatched(db, user.id);
			return {
				username: user.username,
				today: today(),
				ratings:
					'Ratings are whole numbers from 1 (worst) to 10 (best). The user sees them as ' +
					(user.ratingScale === 'stars'
						? 'stars out of 5: divide by 2 when you talk to the user (8 = 4 stars, 9 = 4.5 stars).'
						: 'marks out of 10.'),
				films_watched: watched.filter((item) => item.work.kind === 'film').length,
				series_watched: watched.filter((item) => item.work.kind === 'series').length,
				diary_entries: listDiaryEntries(db, user.id).length,
				watchlist_titles: listWatchlist(db, user.id).length,
				lists: listLists(db, user.id).length
			};
		}
	},
	{
		name: 'search_titles',
		title: 'Search films and series',
		description:
			'Finds films and series by name in the film database and returns their ids. Use it to get the "title_id" of a title before logging it or reading its details. Each result also says whether the user has watched it.',
		inputSchema: schema(
			{
				query: {
					type: 'string',
					description: 'Name of the film or series, such as "Blade Runner". Do not add the year.'
				},
				kind: {
					type: 'string',
					enum: [...kindChoices],
					description: 'Search only films, only series, or both with "any". Default "any".'
				}
			},
			['query']
		),
		writes: false,
		run: async (args, user) => {
			const kind = choiceArgument(args, 'kind', kindChoices) ?? 'any';
			const results = await searchTitles(
				requiredText(args, 'query'),
				kind === 'any' ? 'all' : kind
			);
			return {
				returned: Math.min(results.length, 10),
				titles: results.slice(0, 10).map((result) => ({
					...describeSearchResult(result),
					...describeState(user.id, result.kind, result.id)
				})),
				...(results.length === 0
					? { hint: 'Nothing found. Check the spelling or try fewer words.' }
					: {})
			};
		}
	},
	{
		name: 'get_title',
		title: 'Film or series details',
		description:
			'Returns everything about one film or series: synopsis, year, genres, directors, cast, and what the user did with it (watched, rating, like, watchlist, and every diary entry with its full review).',
		inputSchema: schema({ title: titleProperty, year: yearProperty }, ['title']),
		writes: false,
		run: async (args, user) => {
			const { kind, details } = await resolveTitle(
				requiredText(args, 'title'),
				integerArgument(args, 'year', { min: 1800, max: 2200 })
			);
			const db = getDatabase();
			const work = findWork(db, kind, String(details.id));
			return {
				title_id: titleId(kind, details.id),
				title: details.title,
				original_title: details.originalTitle,
				year: details.year,
				kind,
				tagline: details.tagline,
				synopsis: details.overview,
				genres: details.genres,
				...('directors' in details
					? {
							directors: details.directors.map((person) => person.name),
							runtime_minutes: details.runtime
						}
					: {
							creators: details.creators.map((person) => person.name),
							seasons: details.seasonCount,
							episodes: details.episodeCount
						}),
				cast: details.cast.slice(0, 10).map((member) => member.name),
				user: {
					...describeState(user.id, kind, details.id),
					diary: work
						? listDiaryEntries(db, user.id, work.id).map((entry) => describeEntry(entry))
						: []
				}
			};
		}
	},
	{
		name: 'list_diary',
		title: 'Read the diary',
		description:
			'Lists the diary of the user: every logged viewing with its date, rating, like, review, tags, genres and directors, the latest first. Use it for questions about WHEN something was watched, such as "what did I watch in 2026" (send year 2026) or "what science fiction did I watch last month". Every filter can be combined. For "the last things I watched", call it with no argument, or with kind "film" for films only: the answer starts with the latest viewing. Long reviews are cut; use get_diary_entry for the whole text.',
		inputSchema: schema({
			year: { type: 'integer', description: 'Only viewings of this year, such as 2026.' },
			month: {
				type: 'integer',
				minimum: 1,
				maximum: 12,
				description: 'Only viewings of this month, from 1 (January) to 12. Needs "year".'
			},
			watched_from: {
				type: 'string',
				description: 'Only viewings on this day or later, as YYYY-MM-DD.'
			},
			watched_to: {
				type: 'string',
				description: 'Only viewings on this day or earlier, as YYYY-MM-DD.'
			},
			title: {
				...titleProperty,
				description: `Only viewings of this title. ${titleProperty.description}`
			},
			...titleFilterProperties,
			tag: { type: 'string', description: 'Only entries that carry this tag, such as "cinema".' },
			only_with_review: {
				type: 'boolean',
				description: 'Send true to list only the entries that have a written review.'
			},
			only_rewatches: {
				type: 'boolean',
				description: 'Send true to list only the viewings of something already seen before.'
			},
			sort: {
				type: 'string',
				enum: [...diarySorts],
				description:
					'Order: "newest" (default), "oldest", "rating_high" (best first) or "rating_low" (worst first).'
			},
			limit: limitProperty,
			offset: offsetProperty
		}),
		writes: false,
		run: async (args, user) => {
			const year = integerArgument(args, 'year', { min: 1800, max: 2200 });
			const month = integerArgument(args, 'month', { min: 1, max: 12 });
			if (month !== undefined && year === undefined) {
				throw new ToolError('"month" needs "year".', 'Send "year" together with "month".');
			}
			const period = {
				year,
				month,
				from: readDay(args, 'watched_from'),
				to: readDay(args, 'watched_to')
			};
			const named = textArgument(args, 'title');
			let only: string | undefined;
			if (named !== undefined) {
				const { kind, details } = await resolveTitle(named);
				only = titleId(kind, details.id);
			}
			const filters = readTitleFilters(args);
			const tag = textArgument(args, 'tag')?.toLowerCase();
			const withReview = flagArgument(args, 'only_with_review') ?? false;
			const rewatches = flagArgument(args, 'only_rewatches') ?? false;
			const sort = choiceArgument(args, 'sort', diarySorts) ?? 'newest';
			const { diary } = await loadLibrary(user.id);
			return page(
				sortDiary(
					diary.filter(
						(row) =>
							inPeriod(row.watched_on, period) &&
							(only === undefined || row.title_id === only) &&
							matchesFilters(row, filters) &&
							(tag === undefined || row.tags.includes(tag)) &&
							(!withReview || row.review !== '') &&
							(!rewatches || row.rewatch)
					),
					sort
				).map((row) => showEntry(row, false, user.ratingScale)),
				args,
				'entries'
			);
		}
	},
	{
		name: 'get_diary_entry',
		title: 'Read one diary entry',
		description:
			'Returns one diary entry with its whole review. Get the "entry_id" from list_diary or get_title.',
		inputSchema: schema(
			{ entry_id: { type: 'integer', description: 'Id of the diary entry, such as 42.' } },
			['entry_id']
		),
		writes: false,
		run: (args, user) => describeEntry(entryOf(user.id, args))
	},
	{
		name: 'list_watched',
		title: 'Read the watched titles',
		description:
			'Lists every film and series the user has watched, one line per title, with the rating, the like, the genres, the directors, the running time and the day it was last logged. Use it for questions about WHAT the user has seen and liked, such as "my best rated horror films", "which Villeneuve films have I seen" or "films of the 1980s I watched". Every filter can be combined. Each title comes with the latest review the user wrote. The answer starts with the title watched last unless "sort" says otherwise; for "my last Marvel film" send studio "Marvel" and limit 1. Use list_diary instead when the question is about a period of viewing.',
		inputSchema: schema({
			...titleFilterProperties,
			watched_in_year: {
				type: 'integer',
				description: 'Only titles with a diary entry in this year, such as 2026.'
			},
			sort: {
				type: 'string',
				enum: [...watchedSorts],
				description:
					'Order: "recently_watched" (default), "rating_high" (best first), "rating_low", "title" (A to Z), "release_newest", "release_oldest", "most_logged" (most rewatched first), "longest" or "shortest" (running time).'
			},
			limit: limitProperty,
			offset: offsetProperty
		}),
		writes: false,
		run: async (args, user) => {
			const filters = readTitleFilters(args);
			const year = integerArgument(args, 'watched_in_year', { min: 1800, max: 2200 });
			const { watched } = await loadLibrary(user.id);
			const kept = watched.filter(
				(row) =>
					matchesFilters(row, filters) &&
					(year === undefined || row.watchedOn.some((day) => day.startsWith(String(year))))
			);
			const sort = choiceArgument(args, 'sort', watchedSorts) ?? 'recently_watched';
			return {
				sorted_by: sort,
				...page(
					sortWatched(kept, sort).map((row) => showWatched(row, user.ratingScale)),
					args,
					'titles'
				)
			};
		}
	},
	{
		name: 'get_statistics',
		title: 'Taste and statistics',
		description:
			'Sums up the taste of the user in numbers: totals, average rating, most watched and favourite genres, directors and actors, countries, release decades, viewings per year and month, tags and the highest rated titles. Use it before recommending something, and to learn the exact genre names to filter with. Send "year" for one year of viewing only.',
		inputSchema: schema({
			year: {
				type: 'integer',
				description:
					'Only what was logged in the diary during this year, such as 2026. Leave it out for all time.'
			},
			kind: titleFilterProperties.kind
		}),
		writes: false,
		run: async (args, user) => {
			const year = integerArgument(args, 'year', { min: 1800, max: 2200 });
			const kind = choiceArgument(args, 'kind', kindChoices) ?? 'any';
			const library = await loadLibrary(user.id);
			const ofKind = <Row extends TitleFacts>(rows: Row[]) =>
				rows.filter((row) => kind === 'any' || row.kind === kind);
			const prefix = year === undefined ? '' : String(year);
			return {
				period: year === undefined ? 'all time' : String(year),
				...summarize(
					ofKind(library.watched).filter(
						(row) => year === undefined || row.watchedOn.some((day) => day.startsWith(prefix))
					),
					ofKind(library.diary).filter((row) => row.watched_on.startsWith(prefix))
				)
			};
		}
	},
	{
		name: 'list_watchlist',
		title: 'Read the watchlist',
		description:
			'Lists the watchlist of the user: the films and series the user wants to watch later, the latest added first.',
		inputSchema: schema({ limit: limitProperty, offset: offsetProperty }),
		writes: false,
		run: (args, user) =>
			page(
				listWatchlist(getDatabase(), user.id).map((item) => ({
					...describeWork(item.work),
					added_on: item.addedAt.toISOString().slice(0, 10),
					note: item.note,
					tags: item.tags
				})),
				args,
				'titles'
			)
	},
	{
		name: 'list_lists',
		title: 'Read the lists',
		description:
			'Lists the custom lists the user made, with the id, name, description and number of titles of each. Use get_list to read the titles of one list.',
		inputSchema: schema({}),
		writes: false,
		run: (_args, user) => {
			const lists = listLists(getDatabase(), user.id);
			return {
				total: lists.length,
				lists: lists.map((list) => ({
					list_id: list.id,
					name: list.name,
					description: list.description,
					ranked: list.ranked,
					tags: list.tags,
					titles: list.count
				}))
			};
		}
	},
	{
		name: 'get_list',
		title: 'Read one list',
		description:
			'Returns the titles of one custom list of the user, in order, with the note of each. Get the "list_id" from list_lists.',
		inputSchema: schema(
			{
				list_id: { type: 'integer', description: 'Id of the list, such as 3.' },
				limit: limitProperty,
				offset: offsetProperty
			},
			['list_id']
		),
		writes: false,
		run: (args, user) => {
			const id = integerArgument(args, 'list_id', { min: 1, max: Number.MAX_SAFE_INTEGER });
			const list = id === undefined ? undefined : getList(getDatabase(), user.id, id);
			if (!list) {
				throw new ToolError(
					'No list has this "list_id".',
					'Call list_lists to find the right "list_id".'
				);
			}
			return {
				list_id: list.id,
				name: list.name,
				description: list.description,
				ranked: list.ranked,
				...page(
					list.items.map((item, index) => ({
						position: index + 1,
						...describeWork(item.work),
						note: item.note
					})),
					args,
					'titles'
				)
			};
		}
	},
	{
		name: 'log_viewing',
		title: 'Log a viewing',
		description:
			'Adds a diary entry: the user watched a film or a series on a day. Use it when the user says they watched something. Only "title" is needed; add the rating, like and review only when the user gave them. It also marks the title as watched and takes it off the watchlist. Each call adds a new entry, so call it once per viewing.',
		inputSchema: schema(
			{
				title: titleProperty,
				year: yearProperty,
				watched_on: {
					type: 'string',
					description:
						'Day of the viewing as YYYY-MM-DD, such as "2026-03-14". Leave it out for today. Not in the future.'
				},
				rating_out_of_10: ratingProperty,
				liked: {
					type: 'boolean',
					description: 'true when the user liked or loved it. Default false.'
				},
				review: {
					type: 'string',
					description:
						'What the user wrote about it, in their own words. Leave it out when there is none.'
				},
				rewatch: {
					type: 'boolean',
					description: 'true when the user had already seen it before. Default false.'
				},
				contains_spoilers: {
					type: 'boolean',
					description: 'true when the review reveals the plot. Default false.'
				},
				tags: {
					type: 'array',
					items: { type: 'string' },
					description:
						'Short labels, such as ["cinema", "with friends"]. Leave it out when there are none.'
				},
				season: {
					type: 'integer',
					description:
						'Series only: the season watched, such as 2. Leave it out for a film or a whole series.'
				},
				series_status: {
					type: 'string',
					enum: [...seriesStatuses],
					description: 'Series only: where the user stands with the series after this viewing.'
				}
			},
			['title']
		),
		writes: true,
		run: async (args, user) => {
			const title = await resolveTitle(
				requiredText(args, 'title'),
				integerArgument(args, 'year', { min: 1800, max: 2200 })
			);
			const review = readReview(args) ?? '';
			const status = choiceArgument(args, 'series_status', seriesStatuses) ?? null;
			if (status !== null && title.kind === 'film') {
				throw new ToolError(
					'A film has no series status.',
					'Call the tool again without "series_status".'
				);
			}
			const input: DiaryEntryInput = {
				watchedOn: readDate(args) ?? today(),
				season: readSeason(args, title.kind) ?? null,
				status,
				rating: readRating(args) ?? null,
				liked: flagArgument(args, 'liked') ?? false,
				rewatch: flagArgument(args, 'rewatch') ?? false,
				review,
				containsSpoilers: review !== '' && (flagArgument(args, 'contains_spoilers') ?? false),
				tags: parseTags(tagsArgument(args, 'tags') ?? '')
			};
			const db = getDatabase();
			const work = storeTitle(title);
			const entryId = createDiaryEntry(db, user.id, work.id, input);
			const entry = getDiaryEntry(db, user.id, entryId);
			return {
				done: `Logged "${work.title}" on ${input.watchedOn}.`,
				entry: entry ? describeEntry(entry) : { entry_id: entryId }
			};
		}
	},
	{
		name: 'update_diary_entry',
		title: 'Change a diary entry',
		description:
			'Changes an existing diary entry. Send "entry_id" and only the fields to change; every field left out keeps its value. Get the "entry_id" from list_diary or get_title.',
		inputSchema: schema(
			{
				entry_id: { type: 'integer', description: 'Id of the diary entry to change, such as 42.' },
				watched_on: { type: 'string', description: 'New day of the viewing as YYYY-MM-DD.' },
				rating_out_of_10: {
					...ratingProperty,
					minimum: 0,
					description: `${ratingProperty.description} Send 0 to remove the rating.`
				},
				liked: { type: 'boolean', description: 'true when the user liked it, false when not.' },
				review: {
					type: 'string',
					description: 'New text of the review. Send an empty text "" to remove the review.'
				},
				rewatch: { type: 'boolean', description: 'true when it was not the first viewing.' },
				contains_spoilers: {
					type: 'boolean',
					description: 'true when the review reveals the plot.'
				},
				tags: {
					type: 'array',
					items: { type: 'string' },
					description: 'New labels, replacing the old ones. Send [] to remove every label.'
				},
				season: { type: 'integer', description: 'Series only: the season watched.' }
			},
			['entry_id']
		),
		writes: true,
		run: (args, user) => {
			const entry = entryOf(user.id, args);
			const review = readReview(args) ?? entry.review;
			const rating = readRating(args);
			const tags = tagsArgument(args, 'tags');
			const input: DiaryEntryInput = {
				watchedOn: readDate(args) ?? entry.watchedOn,
				season: readSeason(args, entry.work.kind) ?? entry.season,
				status: null,
				rating: rating === undefined ? entry.rating : rating,
				liked: flagArgument(args, 'liked') ?? entry.liked,
				rewatch: flagArgument(args, 'rewatch') ?? entry.rewatch,
				review,
				containsSpoilers:
					review !== '' && (flagArgument(args, 'contains_spoilers') ?? entry.containsSpoilers),
				tags: tags === undefined && !Array.isArray(args.tags) ? entry.tags : parseTags(tags ?? '')
			};
			const db = getDatabase();
			updateDiaryEntry(db, user.id, entry.id, input);
			const updated = getDiaryEntry(db, user.id, entry.id);
			return {
				done: `Changed the diary entry ${String(entry.id)} of "${entry.work.title}".`,
				entry: describeEntry(updated ?? entry)
			};
		}
	},
	{
		name: 'delete_diary_entry',
		title: 'Delete a diary entry',
		description:
			'Deletes one diary entry for good, with its review. Only call it when the user clearly asked to delete that entry. Get the "entry_id" from list_diary or get_title.',
		inputSchema: schema(
			{
				entry_id: { type: 'integer', description: 'Id of the diary entry to delete, such as 42.' }
			},
			['entry_id']
		),
		writes: true,
		destructive: true,
		run: (args, user) => {
			const entry = entryOf(user.id, args);
			deleteDiaryEntry(getDatabase(), user.id, entry.id);
			return {
				done: `Deleted the diary entry ${String(entry.id)}: "${entry.work.title}" watched on ${entry.watchedOn}.`
			};
		}
	},
	{
		name: 'set_title_status',
		title: 'Mark a title',
		description:
			'Changes what the user did with a film or series without writing a diary entry: mark it watched or not watched, rate it, like it, or put it on the watchlist. Send "title" and only the fields to change. Use log_viewing instead when the user says when they watched it or gives a review.',
		inputSchema: schema(
			{
				title: titleProperty,
				year: yearProperty,
				watched: {
					type: 'boolean',
					description: 'true to mark it as watched, false to mark it as not watched.'
				},
				rating_out_of_10: {
					...ratingProperty,
					minimum: 0,
					description: `${ratingProperty.description} Send 0 to remove the rating. Rating a title marks it as watched.`
				},
				liked: { type: 'boolean', description: 'true to like it, false to remove the like.' },
				in_watchlist: {
					type: 'boolean',
					description:
						'true to add it to the watchlist (titles to watch later), false to take it off.'
				}
			},
			['title']
		),
		writes: true,
		run: async (args, user) => {
			const watched = flagArgument(args, 'watched');
			const liked = flagArgument(args, 'liked');
			const rating = readRating(args);
			const inWatchlist = flagArgument(args, 'in_watchlist');
			if ([watched, liked, rating, inWatchlist].every((value) => value === undefined)) {
				throw new ToolError(
					'Nothing to change.',
					'Send at least one of "watched", "rating_out_of_10", "liked" or "in_watchlist".'
				);
			}
			const title = await resolveTitle(
				requiredText(args, 'title'),
				integerArgument(args, 'year', { min: 1800, max: 2200 })
			);
			const db = getDatabase();
			const work = storeTitle(title);
			if (watched !== undefined && !setWatched(db, user.id, work.id, watched)) {
				throw new ToolError(
					`"${work.title}" has diary entries, so it stays watched.`,
					'Delete its diary entries with delete_diary_entry first, if the user really wants that.'
				);
			}
			if (liked !== undefined) setLiked(db, user.id, work.id, liked);
			if (rating !== undefined) setRating(db, user.id, work.id, rating);
			if (inWatchlist === true) {
				const state = getWorkState(db, user.id, work.id);
				if (state.watched) {
					throw new ToolError(
						`"${work.title}" is already watched, so it cannot go on the watchlist.`,
						'Tell the user the title is already watched.'
					);
				}
				if (!state.inWatchlist) addToWatchlist(db, user.id, work.id, { note: '', tags: [] });
			}
			if (inWatchlist === false) deleteFromWatchlist(db, user.id, work.id);
			return {
				done: `Updated "${work.title}".`,
				...describeWork(work),
				...describeState(user.id, work.kind, work.externalId)
			};
		}
	}
];

/** Tools a key may call: every tool, or only those that read. */
export function toolsFor(canWrite: boolean): Tool[] {
	return canWrite ? tools : tools.filter((tool) => !tool.writes);
}
