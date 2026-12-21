import { describe, expect, it } from 'vitest';
import {
	inPeriod,
	matchesFilters,
	readTitleFilters,
	showEntry,
	showWatched,
	sortDiary,
	namesArgument,
	ratingWords,
	sortWatchlist,
	titlesNamed,
	posterUrl,
	withLinks,
	sortWatched,
	summarize,
	type DiaryRow,
	type WatchedRow
} from './query';

function watched(overrides: Partial<WatchedRow>): WatchedRow {
	return {
		title_id: 'film:1',
		title: 'A',
		year: 2000,
		kind: 'film',
		genres: [],
		directors: [],
		cast: [],
		countries: [],
		studios: [],
		runtime_minutes: null,
		rating_out_of_10: null,
		liked: false,
		times_logged: 0,
		last_watched_on: null,
		latest_review: '',
		watchedOn: [],
		...overrides
	};
}

function entry(overrides: Partial<DiaryRow>): DiaryRow {
	return {
		title_id: 'film:1',
		title: 'A',
		year: 2000,
		kind: 'film',
		genres: [],
		directors: [],
		cast: [],
		countries: [],
		studios: [],
		runtime_minutes: null,
		entry_id: 1,
		watched_on: '2026-01-01',
		season: null,
		rating_out_of_10: null,
		liked: false,
		rewatch: false,
		review: '',
		contains_spoilers: false,
		tags: [],
		...overrides
	};
}

const blade = watched({
	title_id: 'film:78',
	title: 'Blade Runner',
	year: 1982,
	genres: ['Science Fiction', 'Drama'],
	directors: ['Ridley Scott'],
	cast: ['Harrison Ford'],
	countries: ['United States'],
	runtime_minutes: 117,
	rating_out_of_10: 9,
	liked: true,
	times_logged: 2,
	last_watched_on: '2026-03-14',
	watchedOn: ['2024-01-01', '2026-03-14']
});
const amelie = watched({
	title_id: 'film:194',
	title: 'Amélie',
	year: 2001,
	genres: ['Comédie', 'Romance'],
	directors: ['Jean-Pierre Jeunet'],
	runtime_minutes: 122,
	rating_out_of_10: 6
});
const show = watched({ title_id: 'series:1', title: 'Show', kind: 'series', year: null });

const keep = (args: Record<string, unknown>) =>
	[blade, amelie, show]
		.filter((row) => matchesFilters(row, readTitleFilters(args)))
		.map((row) => row.title);

describe('matchesFilters', () => {
	it('keeps everything without a filter', () => {
		expect(keep({})).toEqual(['Blade Runner', 'Amélie', 'Show']);
	});

	it('narrows by kind, genre, director and actor, however loosely they are written', () => {
		expect(keep({ kind: 'series' })).toEqual(['Show']);
		expect(keep({ genre: 'sci-fi' })).toEqual(['Blade Runner']);
		expect(keep({ genre: 'science fiction' })).toEqual(['Blade Runner']);
		expect(keep({ genre: 'comedie' })).toEqual(['Amélie']);
		expect(keep({ director: 'scott' })).toEqual(['Blade Runner']);
		expect(keep({ director: 'jean pierre jeunet' })).toEqual(['Amélie']);
		expect(keep({ actor: 'Harrison' })).toEqual(['Blade Runner']);
	});

	it('narrows by release years, leaving out a title whose year is unknown', () => {
		expect(keep({ released_from: 1980, released_to: 1989 })).toEqual(['Blade Runner']);
		expect(keep({ released_from: '2000' })).toEqual(['Amélie']);
		expect(keep({ released_to: 1990 })).toEqual(['Blade Runner']);
	});

	it('narrows by rating and like, an unrated title never passing a rating filter', () => {
		expect(keep({ min_rating_out_of_10: 8 })).toEqual(['Blade Runner']);
		expect(keep({ max_rating_out_of_10: 6 })).toEqual(['Amélie']);
		expect(keep({ liked_only: 'true' })).toEqual(['Blade Runner']);
	});

	it('combines filters', () => {
		expect(keep({ genre: 'drama', min_rating_out_of_10: 8, released_to: 1990 })).toEqual([
			'Blade Runner'
		]);
		expect(keep({ genre: 'drama', kind: 'series' })).toEqual([]);
	});
});

describe('sorting', () => {
	const titles = (rows: WatchedRow[]) => rows.map((row) => row.title);

	it('orders watched titles, those missing the value last', () => {
		const rows = [amelie, show, blade];
		expect(titles(sortWatched(rows, 'rating_high'))).toEqual(['Blade Runner', 'Amélie', 'Show']);
		expect(titles(sortWatched(rows, 'rating_low'))).toEqual(['Amélie', 'Blade Runner', 'Show']);
		expect(titles(sortWatched(rows, 'release_oldest'))).toEqual(['Blade Runner', 'Amélie', 'Show']);
		expect(titles(sortWatched(rows, 'release_newest'))).toEqual(['Amélie', 'Blade Runner', 'Show']);
		expect(titles(sortWatched(rows, 'longest'))).toEqual(['Amélie', 'Blade Runner', 'Show']);
		expect(titles(sortWatched(rows, 'most_logged'))[0]).toBe('Blade Runner');
		expect(titles(sortWatched(rows, 'recently_watched'))[0]).toBe('Blade Runner');
		expect(titles(sortWatched(rows, 'title'))).toEqual(['Amélie', 'Blade Runner', 'Show']);
	});

	it('orders diary entries', () => {
		const rows = [
			entry({ entry_id: 3, watched_on: '2026-03-01', rating_out_of_10: 4 }),
			entry({ entry_id: 2, watched_on: '2026-02-01', rating_out_of_10: null }),
			entry({ entry_id: 1, watched_on: '2026-01-01', rating_out_of_10: 9 })
		];
		const ids = (sorted: DiaryRow[]) => sorted.map((row) => row.entry_id);
		expect(ids(sortDiary(rows, 'newest'))).toEqual([3, 2, 1]);
		expect(ids(sortDiary(rows, 'oldest'))).toEqual([1, 2, 3]);
		expect(ids(sortDiary(rows, 'rating_high'))).toEqual([1, 3, 2]);
		expect(ids(sortDiary(rows, 'rating_low'))).toEqual([3, 1, 2]);
	});
});

describe('inPeriod', () => {
	const none = { year: undefined, month: undefined, from: undefined, to: undefined };

	it('tells whether a day falls in a year, a month or between two days', () => {
		expect(inPeriod('2026-03-14', none)).toBe(true);
		expect(inPeriod('2026-03-14', { ...none, year: 2026 })).toBe(true);
		expect(inPeriod('2026-03-14', { ...none, year: 2025 })).toBe(false);
		expect(inPeriod('2026-03-14', { ...none, year: 2026, month: 3 })).toBe(true);
		expect(inPeriod('2026-03-14', { ...none, year: 2026, month: 4 })).toBe(false);
		expect(inPeriod('2026-03-14', { ...none, from: '2026-03-14', to: '2026-03-14' })).toBe(true);
		expect(inPeriod('2026-03-14', { ...none, from: '2026-03-15' })).toBe(false);
		expect(inPeriod('2026-03-14', { ...none, to: '2026-03-13' })).toBe(false);
	});
});

describe('answers', () => {
	it('leave out what only serves searching', () => {
		expect(showWatched(blade, 'stars')).not.toHaveProperty('cast');
		expect(showWatched(blade, 'stars')).not.toHaveProperty('watchedOn');
		expect(showWatched(blade, 'stars')).toMatchObject({ genres: ['Science Fiction', 'Drama'] });
	});

	it('cut a long review in a list and say so', () => {
		const long = entry({ review: 'word '.repeat(200) });
		const cut = showEntry(long, false, 'stars');
		expect(cut.review.length).toBeLessThan(410);
		expect(cut).toMatchObject({ review_is_cut: true });
		expect(showEntry(long, true, 'stars').review).toBe(long.review);
		expect(showEntry(entry({ review: 'Short.' }), false, 'stars')).not.toHaveProperty(
			'review_is_cut'
		);
	});
});

describe('summarize', () => {
	it('sums up what was watched and what is liked best', () => {
		const diary = [
			entry({ title_id: 'film:78', watched_on: '2026-03-14', rewatch: true, tags: ['cinema'] }),
			entry({ title_id: 'film:78', watched_on: '2024-01-01', review: 'Tears in rain.' })
		];
		const summary = summarize([blade, amelie, show], diary);
		expect(summary).toMatchObject({
			titles_watched: 3,
			films_watched: 2,
			series_watched: 1,
			diary_entries: 2,
			reviews_written: 1,
			rewatches: 1,
			titles_liked: 1,
			titles_rated: 2,
			average_rating_out_of_10: 7.5,
			hours_of_film_watched: 4
		});
		expect(summary.favourite_genres.map((genre) => genre.name)).toEqual([
			'Drama',
			'Science Fiction'
		]);
		expect(summary.most_watched_directors).toContainEqual({ name: 'Ridley Scott', count: 1 });
		expect(summary.titles_by_release_decade).toEqual([
			{ name: '1980s', count: 1 },
			{ name: '2000s', count: 1 }
		]);
		expect(summary.diary_entries_by_year).toEqual([
			{ name: '2026', count: 1 },
			{ name: '2024', count: 1 }
		]);
		expect(summary.ratings_given[8]).toEqual({ rating_out_of_10: 9, titles: 1 });
		expect(summary.highest_rated_titles[0]).toMatchObject({ title_id: 'film:78' });
		expect(summary.most_used_tags).toEqual([{ name: 'cinema', count: 1 }]);
	});

	it('writes a rating the way the user reads it', () => {
		expect(ratingWords(9, 'stars')).toBe('4.5 stars out of 5');
		expect(ratingWords(2, 'stars')).toBe('1 star out of 5');
		expect(ratingWords(1, 'stars')).toBe('0.5 stars out of 5');
		expect(ratingWords(7, 'ten')).toBe('7 out of 10');
		expect(ratingWords(null, 'stars')).toBe('not rated');
		expect(showWatched(blade, 'stars').rating_in_words).toMatch(/stars out of 5$/);
	});

	it('narrows titles by words of their name and by studio', () => {
		const spider = watched({ title: 'Spider-Man: Brand New Day', studios: ['Marvel Studios'] });
		const filters = (args: Record<string, unknown>) => readTitleFilters(args);
		expect(matchesFilters(spider, filters({ studio: 'marvel' }))).toBe(true);
		expect(matchesFilters(spider, filters({ studio: 'Pixar' }))).toBe(false);
		expect(matchesFilters(spider, filters({ title_contains: 'spider man' }))).toBe(true);
		expect(matchesFilters(blade, filters({ title_contains: 'spider' }))).toBe(false);
	});

	it('shows the latest review of a watched title, cut when long', () => {
		const shown = showWatched(watched({ latest_review: 'x'.repeat(500), studios: ['A24'] }), 'ten');
		expect(shown.latest_review).toHaveLength(403);
		expect(shown).not.toHaveProperty('studios');
	});

	it('finds titles by name, preferring the exact name and the year asked', () => {
		const rows = [
			{ title: 'Blade Runner', year: 1982 },
			{ title: 'Blade Runner 2049', year: 2017 },
			{ title: 'Dune', year: 1984 },
			{ title: 'Dune', year: 2021 }
		];
		expect(titlesNamed(rows, 'blade runner')).toEqual([rows[0]]);
		expect(titlesNamed(rows, 'Blade Runner', 2017)).toEqual([rows[1]]);
		expect(titlesNamed(rows, 'Dune (2021)')).toEqual([rows[3]]);
		expect(titlesNamed(rows, 'blade')).toHaveLength(2);
		expect(titlesNamed(rows, 'blade', undefined, true)).toEqual([]);
	});

	it('orders the watchlist and reads lists of names', () => {
		const row = (title: string, year: number | null, runtime: number | null) => ({
			...watched({ title, year, runtime_minutes: runtime }),
			added_on: '2026-01-01'
		});
		const rows = [row('B', 2001, 90), row('A', null, 150), row('C', 1999, null)];
		expect(sortWatchlist(rows, 'title').map((item) => item.title)).toEqual(['A', 'B', 'C']);
		expect(sortWatchlist(rows, 'release_oldest').map((item) => item.title)).toEqual([
			'C',
			'B',
			'A'
		]);
		expect(sortWatchlist(rows, 'shortest').map((item) => item.title)).toEqual(['B', 'A', 'C']);
		expect(namesArgument({ titles: ['Alien', ' ', 'Arrival'] }, 'titles')).toEqual([
			'Alien',
			'Arrival'
		]);
		expect(namesArgument({ titles: 'Alien\nArrival' }, 'titles')).toEqual(['Alien', 'Arrival']);
		expect(() => namesArgument({}, 'titles')).toThrow('"titles" is missing.');
	});

	it('adds a link after the name of every title and list, however deep', () => {
		const links = {
			title: (kind: string, id: string) => `/${kind}/${id}`,
			list: (id: number) => `/lists/${String(id)}`,
			search: (name: string) => `/search?q=${name}`
		};
		expect(
			withLinks(
				{
					list_id: 3,
					name: 'Neon',
					titles: [{ position: 1, title_id: 'series:1400', title: 'Neon Precinct', year: 2019 }],
					results: [
						{ asked: 'Alien', watched: false, matches: [] },
						{ asked: 'Dune', matches: [{ title_id: 'film:1', title: 'Dune' }] }
					],
					count: 2,
					note: null
				},
				links
			)
		).toEqual({
			list_id: 3,
			name: 'Neon',
			link: '/lists/3',
			titles: [
				{
					position: 1,
					title_id: 'series:1400',
					title: 'Neon Precinct',
					link: '/series/1400',
					year: 2019
				}
			],
			results: [
				{ asked: 'Alien', link: '/search?q=Alien', watched: false, matches: [] },
				{ asked: 'Dune', matches: [{ title_id: 'film:1', title: 'Dune', link: '/film/1' }] }
			],
			count: 2,
			note: null
		});
		expect(withLinks({ title_id: 'not an id', title: 'x' }, links)).toEqual({
			title_id: 'not an id',
			title: 'x'
		});
	});

	it('gives the TMDB poster of a title, preferring the one the lookup chose', () => {
		expect(posterUrl('/a.jpg')).toBe('https://image.tmdb.org/t/p/w500/a.jpg');
		expect(posterUrl('/media/custom/1.webp?x')).toBeNull();
		expect(posterUrl(null)).toBeNull();
		const links = {
			title: () => '/t',
			poster: (_kind: string, id: string, given: string | null) =>
				id === '1' ? '/chosen.jpg' : given
		};
		expect(
			withLinks(
				[
					{ title_id: 'film:1', title: 'A', poster_path: '/given.jpg' },
					{ title_id: 'film:2', title: 'B', poster_path: '/given.jpg' },
					{ title_id: 'film:3', title: 'C', poster_path: null }
				],
				links
			)
		).toEqual([
			{
				title_id: 'film:1',
				title: 'A',
				link: '/t',
				poster: 'https://image.tmdb.org/t/p/w500/chosen.jpg'
			},
			{
				title_id: 'film:2',
				title: 'B',
				link: '/t',
				poster: 'https://image.tmdb.org/t/p/w500/given.jpg'
			},
			{ title_id: 'film:3', title: 'C', link: '/t' }
		]);
	});
});
