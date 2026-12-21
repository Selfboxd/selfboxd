import {
	choiceArgument,
	flagArgument,
	integerArgument,
	textArgument,
	ToolError,
	type ToolArguments
} from './arguments';

/** A film or a series of the library, with what is known about it, as assistants read it. */
export interface TitleFacts {
	title_id: string;
	title: string;
	/** Year of release. */
	year: number | null;
	kind: 'film' | 'series';
	genres: string[];
	directors: string[];
	/** Main cast; answers show the first names only. */
	cast: string[];
	countries: string[];
	/** Production companies; left out of answers, only searched. */
	studios: string[];
	runtime_minutes: number | null;
}

/** A watched title: its facts, what the user thought of it and when it was logged. */
export interface WatchedRow extends TitleFacts {
	rating_out_of_10: number | null;
	liked: boolean;
	/** Number of diary entries of the title. */
	times_logged: number;
	/** Day of the latest diary entry, `null` without one. */
	last_watched_on: string | null;
	/** Latest review the user wrote about the title, empty without one. */
	latest_review: string;
	/** Days of every diary entry; left out of answers. */
	watchedOn: string[];
}

/** A diary entry with the facts of its title. */
export interface DiaryRow extends TitleFacts {
	entry_id: number | null;
	watched_on: string;
	season: number | null;
	rating_out_of_10: number | null;
	liked: boolean;
	rewatch: boolean;
	review: string;
	contains_spoilers: boolean;
	tags: string[];
}

const kinds = ['any', 'film', 'series'] as const;
const years = { min: 1800, max: 2200 };
const ratings = { min: 1, max: 10 };

/** Arguments that narrow titles, shared by every tool that lists some. */
export const titleFilterProperties = {
	kind: {
		type: 'string',
		enum: [...kinds],
		description: 'Only films, only series, or both with "any". Default "any".'
	},
	title_contains: {
		type: 'string',
		description:
			'Only titles whose name contains these words, such as "Spider-Man" or "Star Wars". Good for a film series.'
	},
	studio: {
		type: 'string',
		description:
			'Only titles produced by this company, such as "Marvel", "Pixar", "A24" or "Studio Ghibli". Part of the name is enough. Use it for "the last Marvel I watched".'
	},
	genre: {
		type: 'string',
		description:
			'Only titles of this genre, such as "Science Fiction", "Horror", "Comedy" or "Documentary". Best: a genre name exactly as get_statistics lists it in "most_watched_genres".'
	},
	director: {
		type: 'string',
		description:
			'Only titles directed (or created, for a series) by this person, such as "Denis Villeneuve". Part of the name is enough.'
	},
	actor: {
		type: 'string',
		description:
			'Only titles with this person in the main cast, such as "Ryan Gosling". Part of the name is enough.'
	},
	released_from: {
		type: 'integer',
		description:
			'Only titles released in this year or later. For the 1980s send released_from 1980 and released_to 1989.'
	},
	released_to: {
		type: 'integer',
		description:
			'Only titles released in this year or earlier. For one year, send the same year in released_from and released_to.'
	},
	min_rating_out_of_10: {
		type: 'integer',
		minimum: 1,
		maximum: 10,
		description: 'Only what the user rated at least this, from 1 to 10. 8 means 4 stars or more.'
	},
	max_rating_out_of_10: {
		type: 'integer',
		minimum: 1,
		maximum: 10,
		description: 'Only what the user rated at most this, from 1 to 10. 4 means 2 stars or less.'
	},
	liked_only: { type: 'boolean', description: 'Send true to keep only what the user liked.' }
} as const;

export interface TitleFilters {
	kind: (typeof kinds)[number];
	titleContains: string | undefined;
	studio: string | undefined;
	genre: string | undefined;
	director: string | undefined;
	actor: string | undefined;
	releasedFrom: number | undefined;
	releasedTo: number | undefined;
	minRating: number | undefined;
	maxRating: number | undefined;
	likedOnly: boolean;
}

export function readTitleFilters(args: ToolArguments): TitleFilters {
	return {
		kind: choiceArgument(args, 'kind', kinds) ?? 'any',
		titleContains: textArgument(args, 'title_contains'),
		studio: textArgument(args, 'studio'),
		genre: textArgument(args, 'genre'),
		director: textArgument(args, 'director'),
		actor: textArgument(args, 'actor'),
		releasedFrom: integerArgument(args, 'released_from', years),
		releasedTo: integerArgument(args, 'released_to', years),
		minRating: integerArgument(args, 'min_rating_out_of_10', ratings),
		maxRating: integerArgument(args, 'max_rating_out_of_10', ratings),
		likedOnly: flagArgument(args, 'liked_only') ?? false
	};
}

/** Lower case without accents or punctuation, so that names compare loosely. */
export function fold(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

/** Other words assistants use for a genre, by the name TMDB gives it. */
const genreAliases: Record<string, string> = {
	'sci fi': 'science fiction',
	scifi: 'science fiction',
	sf: 'science fiction',
	'science fiction fantasy': 'sci fi fantasy',
	animated: 'animation',
	anime: 'animation',
	documentaries: 'documentary',
	romantic: 'romance',
	musical: 'music',
	suspense: 'thriller',
	historical: 'history',
	kids: 'family',
	scary: 'horror'
};

function hasGenre(genres: string[], wanted: string): boolean {
	const asked = fold(wanted);
	const name = genreAliases[asked] ?? asked;
	return genres.some((genre) => {
		const folded = fold(genre);
		return folded === name || folded.includes(name) || folded.includes(asked);
	});
}

function hasName(names: string[], wanted: string): boolean {
	const asked = fold(wanted);
	return names.some((name) => fold(name).includes(asked));
}

/** Whether a title, with the rating and like the user gave, passes the filters. */
export function matchesFilters(
	row: TitleFacts & { rating_out_of_10: number | null; liked: boolean },
	filters: TitleFilters
): boolean {
	if (filters.kind !== 'any' && row.kind !== filters.kind) return false;
	if (filters.titleContains !== undefined && !hasName([row.title], filters.titleContains)) {
		return false;
	}
	if (filters.studio !== undefined && !hasName(row.studios, filters.studio)) return false;
	if (filters.genre !== undefined && !hasGenre(row.genres, filters.genre)) return false;
	if (filters.director !== undefined && !hasName(row.directors, filters.director)) return false;
	if (filters.actor !== undefined && !hasName(row.cast, filters.actor)) return false;
	if (filters.releasedFrom !== undefined && (row.year ?? -Infinity) < filters.releasedFrom) {
		return false;
	}
	if (filters.releasedTo !== undefined && (row.year ?? Infinity) > filters.releasedTo) return false;
	if (filters.minRating !== undefined && (row.rating_out_of_10 ?? 0) < filters.minRating) {
		return false;
	}
	if (
		filters.maxRating !== undefined &&
		(row.rating_out_of_10 === null || row.rating_out_of_10 > filters.maxRating)
	) {
		return false;
	}
	return !filters.likedOnly || row.liked;
}

export const watchedSorts = [
	'recently_watched',
	'rating_high',
	'rating_low',
	'title',
	'release_newest',
	'release_oldest',
	'most_logged',
	'longest',
	'shortest'
] as const;

export type WatchedSort = (typeof watchedSorts)[number];

/** Orders watched titles; the order they came in, latest change first, breaks ties. */
export function sortWatched(rows: WatchedRow[], sort: WatchedSort): WatchedRow[] {
	const by = (value: (row: WatchedRow) => number, missing: number) =>
		rows.toSorted((a, b) => {
			const left = value(a);
			const right = value(b);
			return (Number.isNaN(left) ? missing : left) - (Number.isNaN(right) ? missing : right);
		});
	const number = (value: number | null) => value ?? Number.NaN;
	switch (sort) {
		case 'recently_watched':
			return rows.toSorted((a, b) =>
				(b.last_watched_on ?? '').localeCompare(a.last_watched_on ?? '')
			);
		case 'rating_high':
			return by((row) => -number(row.rating_out_of_10), Infinity);
		case 'rating_low':
			return by((row) => number(row.rating_out_of_10), Infinity);
		case 'title':
			return rows.toSorted((a, b) => a.title.localeCompare(b.title));
		case 'release_newest':
			return by((row) => -number(row.year), Infinity);
		case 'release_oldest':
			return by((row) => number(row.year), Infinity);
		case 'most_logged':
			return by((row) => -row.times_logged, Infinity);
		case 'longest':
			return by((row) => -number(row.runtime_minutes), Infinity);
		case 'shortest':
			return by((row) => number(row.runtime_minutes), Infinity);
	}
}

export const diarySorts = ['newest', 'oldest', 'rating_high', 'rating_low'] as const;

export type DiarySort = (typeof diarySorts)[number];

/** Orders diary entries given the latest first. */
export function sortDiary(rows: DiaryRow[], sort: DiarySort): DiaryRow[] {
	switch (sort) {
		case 'newest':
			return rows;
		case 'oldest':
			return rows.toReversed();
		case 'rating_high':
			return rows.toSorted((a, b) => (b.rating_out_of_10 ?? 0) - (a.rating_out_of_10 ?? 0));
		case 'rating_low':
			return rows.toSorted((a, b) => (a.rating_out_of_10 ?? 11) - (b.rating_out_of_10 ?? 11));
	}
}

export interface DiaryPeriod {
	year: number | undefined;
	month: number | undefined;
	from: string | undefined;
	to: string | undefined;
}

/** Whether a day falls in the period an assistant asked for. */
export function inPeriod(day: string, period: DiaryPeriod): boolean {
	if (period.year !== undefined && !day.startsWith(String(period.year))) return false;
	if (period.month !== undefined && day.slice(5, 7) !== String(period.month).padStart(2, '0')) {
		return false;
	}
	if (period.from !== undefined && day < period.from) return false;
	return period.to === undefined || day <= period.to;
}

/** Returns the object without the named properties. */
function without<Row extends object, Key extends keyof Row>(row: Row, keys: Key[]): Omit<Row, Key> {
	const hidden = new Set<PropertyKey>(keys);
	return Object.fromEntries(Object.entries(row).filter(([key]) => !hidden.has(key))) as Omit<
		Row,
		Key
	>;
}

/** Longest review shown in a list; the whole text comes with one entry. */
const reviewExcerptLength = 400;

/** Members of the cast shown with each title of a list. */
const castShown = 4;

/** How the account shows ratings: stars out of five, or marks out of ten. */
export type RatingScale = 'stars' | 'ten';

/** A rating as the user reads it, ready to be repeated by an assistant. */
export function ratingWords(rating: number | null, scale: RatingScale): string {
	if (rating === null) return 'not rated';
	if (scale === 'ten') return `${String(rating)} out of 10`;
	return `${String(rating / 2)} ${rating === 2 ? 'star' : 'stars'} out of 5`;
}

/** What answers show of a watched title. */
export function showWatched(row: WatchedRow, scale: RatingScale) {
	const cut = row.latest_review.length > reviewExcerptLength;
	return {
		...without(row, ['cast', 'studios', 'watchedOn']),
		main_cast: row.cast.slice(0, castShown),
		rating_in_words: ratingWords(row.rating_out_of_10, scale),
		latest_review: cut ? `${row.latest_review.slice(0, reviewExcerptLength)}...` : row.latest_review
	};
}

/** What answers show of a diary entry, with a long review cut unless `whole`. */
export function showEntry(entry: DiaryRow, whole: boolean, scale: RatingScale) {
	const row = {
		...without(entry, ['cast', 'countries', 'studios']),
		main_cast: entry.cast.slice(0, castShown)
	};
	const cut = !whole && row.review.length > reviewExcerptLength;
	return {
		...row,
		rating_in_words: ratingWords(row.rating_out_of_10, scale),
		review: cut ? `${row.review.slice(0, reviewExcerptLength)}...` : row.review,
		...(cut ? { review_is_cut: true } : {})
	};
}

/** Counts the rows by each value `values` gives, the most frequent first. */
export function tally<Row>(rows: Row[], values: (row: Row) => string[], limit: number) {
	const counts = new Map<string, number>();
	for (const row of rows) {
		for (const value of values(row)) counts.set(value, (counts.get(value) ?? 0) + 1);
	}
	return [...counts.entries()]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.slice(0, limit)
		.map(([name, count]) => ({ name, count }));
}

function average(values: number[]): number | null {
	if (values.length === 0) return null;
	return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;
}

/** The taste of the user in numbers, over the watched titles and diary entries given. */
export function summarize(watched: WatchedRow[], diary: DiaryRow[]) {
	const rated = watched.filter((row) => row.rating_out_of_10 !== null);
	const loved = rated.filter((row) => (row.rating_out_of_10 ?? 0) >= 8);
	const distribution = Array.from({ length: 10 }, (_, index) => ({
		rating_out_of_10: index + 1,
		titles: rated.filter((row) => row.rating_out_of_10 === index + 1).length
	}));
	return {
		titles_watched: watched.length,
		films_watched: watched.filter((row) => row.kind === 'film').length,
		series_watched: watched.filter((row) => row.kind === 'series').length,
		diary_entries: diary.length,
		reviews_written: diary.filter((row) => row.review !== '').length,
		rewatches: diary.filter((row) => row.rewatch).length,
		titles_liked: watched.filter((row) => row.liked).length,
		titles_rated: rated.length,
		average_rating_out_of_10: average(rated.map((row) => row.rating_out_of_10 ?? 0)),
		hours_of_film_watched: Math.round(
			watched.reduce(
				(sum, row) => sum + (row.kind === 'film' ? (row.runtime_minutes ?? 0) : 0),
				0
			) / 60
		),
		ratings_given: distribution,
		most_watched_genres: tally(watched, (row) => row.genres, 12),
		favourite_genres: tally(loved, (row) => row.genres, 8),
		most_watched_directors: tally(watched, (row) => row.directors, 12),
		favourite_directors: tally(loved, (row) => row.directors, 8),
		most_watched_actors: tally(watched, (row) => row.cast, 12),
		countries: tally(watched, (row) => row.countries, 8),
		titles_by_release_decade: tally(
			watched,
			(row) => (row.year === null ? [] : [`${String(Math.floor(row.year / 10) * 10)}s`]),
			20
		).sort((a, b) => a.name.localeCompare(b.name)),
		diary_entries_by_year: tally(diary, (row) => [row.watched_on.slice(0, 4)], 100).sort((a, b) =>
			b.name.localeCompare(a.name)
		),
		diary_entries_by_month: tally(diary, (row) => [row.watched_on.slice(0, 7)], 24).sort((a, b) =>
			b.name.localeCompare(a.name)
		),
		most_used_tags: tally(diary, (row) => row.tags, 15),
		highest_rated_titles: sortWatched(rated, 'rating_high')
			.slice(0, 10)
			.map((row) => ({
				title_id: row.title_id,
				title: row.title,
				year: row.year,
				rating_out_of_10: row.rating_out_of_10
			}))
	};
}

/** A title of the watchlist with its facts. */
export interface WatchlistRow extends TitleFacts {
	added_on: string;
}

export const watchlistSorts = [
	'recently_added',
	'title',
	'release_newest',
	'release_oldest',
	'longest',
	'shortest'
] as const;

export type WatchlistSort = (typeof watchlistSorts)[number];

/** Orders watchlist titles given the latest added first; unknown values go last. */
export function sortWatchlist<Row extends WatchlistRow>(rows: Row[], sort: WatchlistSort): Row[] {
	const by = (value: (row: Row) => number | null, direction: 1 | -1) =>
		rows.toSorted((a, b) => {
			const left = value(a);
			const right = value(b);
			if (left === null || right === null) return left === right ? 0 : left === null ? 1 : -1;
			return (left - right) * direction;
		});
	switch (sort) {
		case 'recently_added':
			return rows;
		case 'title':
			return rows.toSorted((a, b) => a.title.localeCompare(b.title));
		case 'release_newest':
			return by((row) => row.year, -1);
		case 'release_oldest':
			return by((row) => row.year, 1);
		case 'longest':
			return by((row) => row.runtime_minutes, -1);
		case 'shortest':
			return by((row) => row.runtime_minutes, 1);
	}
}

/** A name and the year an assistant wrote after it, as in "Blade Runner (1982)". */
export function splitYear(value: string): { name: string; year: number | undefined } {
	const match = /^(.*\S)\s*\((\d{4})\)$/.exec(value.trim());
	return match
		? { name: match[1] ?? '', year: Number(match[2]) }
		: { name: value, year: undefined };
}

/**
 * Titles with this name: those of the year asked when there are some, else the exact ones,
 * else those containing it. With `exactOnly`, only titles named exactly so.
 */
export function titlesNamed<Row extends { title: string; year: number | null }>(
	rows: Row[],
	value: string,
	year?: number,
	exactOnly = false
): Row[] {
	const split = splitYear(value);
	const wanted = fold(split.name);
	if (wanted === '') return [];
	const asked = year ?? split.year;
	const containing = rows.filter((row) => fold(row.title).includes(wanted));
	const exact = containing.filter((row) => fold(row.title) === wanted);
	const pool = exactOnly ? exact : containing;
	if (asked !== undefined) {
		const exactOfYear = exact.filter((row) => row.year === asked);
		if (exactOfYear.length > 0) return exactOfYear;
		const ofYear = pool.filter((row) => row.year === asked);
		if (ofYear.length > 0) return ofYear;
	}
	return exact.length > 0 ? exact : pool;
}

/** Most names `check_watched` takes in one call. */
export const checkMax = 30;

/** Names to check, sent as a list or as one text with a name per line. */
export function namesArgument(args: ToolArguments, name: string): string[] {
	const value = args[name];
	const names = (
		Array.isArray(value)
			? value.map((item) =>
					typeof item === 'string' || typeof item === 'number' ? String(item) : ''
				)
			: typeof value === 'string'
				? value.split(/[\n;|]/)
				: []
	)
		.map((item) => item.trim())
		.filter((item) => item !== '');
	if (names.length === 0) {
		throw new ToolError(
			`"${name}" is missing.`,
			`Send "${name}" as a list of names, such as ["Alien", "Arrival"].`
		);
	}
	if (names.length > checkMax) {
		throw new ToolError(
			`"${name}" holds too many names.`,
			`Send at most ${String(checkMax)} names in one call.`
		);
	}
	return names;
}

/** Addresses of the pages a person can open, given to assistants with each title and list. */
export interface Linker {
	title: (kind: 'film' | 'series', id: string) => string;
	list?: (id: number) => string;
	/** A search for a name that matched no title. */
	search?: (name: string) => string;
	/**
	 * Path of the TMDB poster of a title, given the one its answer carries in `poster_path`,
	 * or `null` without one.
	 */
	poster?: (kind: 'film' | 'series', id: string, given: string | null) => string | null;
}

/** Host of the TMDB posters, which every assistant can reach. */
const posterHost = 'https://image.tmdb.org/t/p/w500';

/** Path of an official TMDB picture. */
const tmdbPicture = /^\/[A-Za-z0-9_-]{1,120}\.(jpg|jpeg|png|webp)$/;

/** URL of a TMDB poster, or `null` for a path that is not an official TMDB picture. */
export function posterUrl(path: string | null | undefined): string | null {
	return path && tmdbPicture.test(path) ? `${posterHost}${path}` : null;
}

const titleIdPattern = /^(film|series):(\d+)$/;

function posterOf(row: Record<string, unknown>, links: Linker): string | null {
	const id = typeof row.title_id === 'string' ? titleIdPattern.exec(row.title_id) : null;
	if (!id) return null;
	const given = typeof row.poster_path === 'string' ? row.poster_path : null;
	const kind = id[1] === 'film' ? 'film' : 'series';
	return posterUrl(links.poster ? links.poster(kind, id[2] ?? '', given) : given);
}

function linkOf(row: Record<string, unknown>, links: Linker): string | undefined {
	const id = typeof row.title_id === 'string' ? titleIdPattern.exec(row.title_id) : null;
	if (id) return links.title(id[1] === 'film' ? 'film' : 'series', id[2] ?? '');
	if (typeof row.list_id === 'number' && links.list) return links.list(row.list_id);
	if (typeof row.asked === 'string' && Array.isArray(row.matches) && row.matches.length === 0) {
		return links.search?.(row.asked);
	}
	return undefined;
}

/**
 * Gives every title and list of an answer the address of its page, as `link` right after its
 * name, and every title the URL of its TMDB poster, as `poster`, so that assistants can show
 * them. `poster_path`, which only feeds `poster`, leaves the answer.
 */
export function withLinks(value: unknown, links: Linker): unknown {
	if (Array.isArray(value)) return value.map((item) => withLinks(item, links));
	if (typeof value !== 'object' || value === null) return value;
	const row = value as Record<string, unknown>;
	const link = linkOf(row, links);
	const poster = posterOf(row, links);
	const entries = Object.entries(row)
		.filter(([key]) => key !== 'poster_path')
		.map(([key, item]) => [key, withLinks(item, links)] as const);
	const added: (readonly [string, unknown])[] = [
		...(link === undefined ? [] : [['link', link] as const]),
		...(poster === null ? [] : [['poster', poster] as const])
	];
	if (added.length === 0) return Object.fromEntries(entries);
	const after = ['title', 'name', 'asked'].find((key) => key in row);
	const at = after === undefined ? entries.length : entries.findIndex(([key]) => key === after) + 1;
	return Object.fromEntries([...entries.slice(0, at), ...added, ...entries.slice(at)]);
}
