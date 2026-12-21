import { eq } from 'drizzle-orm';
import { imageKey } from '../../catalog/images';
import { pinnedLists, pinnedReviews, type Work } from '../../catalog/library';
import type { DatabaseExecutor } from '../db/connection';
import { users } from '../db/schema';
import { listDeletedEntries, listDiaryEntries } from '../library/diary';
import { readFacts } from '../library/facts';
import { listImageChoices } from '../library/images';
import { getList, listLists } from '../library/lists';
import { getProfile, listFavourites, listLiked } from '../library/profile';
import { listWatched } from '../library/watched';
import { publicStats } from '../library/stats';
import { listWatchlist } from '../library/watchlist';

/** Version of the copy of a profile understood by the platform. */
const snapshotVersion = 1;

/** Path of an official TMDB picture, the only kind the platform accepts. */
const tmdbPath = /^\/[A-Za-z0-9_-]{1,120}\.(jpg|jpeg|png|webp|svg)$/;

interface SnapshotWork {
	kind: 'film' | 'series';
	id: number;
	title: string;
	year: number | null;
	posterPath: string | null;
	/** What TMDB says of the work, once the instance has read it. */
	facts?: SnapshotFacts;
}

/** Public facts of a work, which let readers of the profile sort and search it. */
interface SnapshotFacts {
	genres: string[];
	/** Directors of a film, creators of a series. */
	directors: string[];
	cast: string[];
	/** Production companies. */
	studios: string[];
	/** ISO 3166-1 codes of the production countries. */
	countries: string[];
	/** Running time in minutes of a film. */
	runtime: number | null;
}

/** Everything a public profile shows, in the shape the platform validates. */
export interface Snapshot {
	version: number;
	name: string;
	bio: string;
	location: string;
	ratingScale: 'stars' | 'ten';
	bannerPath: string | null;
	links: { website: string; instagram: string; x: string };
	works: SnapshotWork[];
	favourites: { slot: number; work: number }[];
	diary: {
		id: number;
		work: number;
		watchedOn: string;
		season: number | null;
		rating: number | null;
		liked: boolean;
		rewatch: boolean;
		review: string;
		spoilers: boolean;
		pinned: boolean;
		tags: string[];
		createdAt: string;
	}[];
	watched: { work: number; rating: number | null; liked: boolean }[];
	likes: number[];
	watchlist: { work: number; addedAt: string }[];
	/** Whether the account keeps its watchlist private, in which case it is left out. */
	watchlistHidden: boolean;
	stats: ReturnType<typeof publicStats>;
	/** Entries deleted lately, so that readers of the feed hear of it. */
	deleted: {
		id: number;
		title: string;
		year: number | null;
		watchedOn: string;
		deletedAt: string;
	}[];
	lists: {
		id: number;
		name: string;
		description: string;
		ranked: boolean;
		pinned: boolean;
		updatedAt: string;
		items: { work: number; note: string }[];
	}[];
}

function picture(path: string | null): string | null {
	return path !== null && tmdbPath.test(path) ? path : null;
}

function day(date: Date | string): string {
	return (typeof date === 'string' ? date : date.toISOString()).slice(0, 10);
}

/**
 * The copy of the profile of an account sent to the platform: nothing about the person, the
 * machine or the instance beyond what the account entered. Posters are the ones the account
 * chose, as long as they are official ones.
 */
export function buildSnapshot(db: DatabaseExecutor, userId: number): Snapshot {
	const user = db
		.select({
			username: users.username,
			ratingScale: users.ratingScale,
			watchlistPrivate: users.watchlistPrivate
		})
		.from(users)
		.where(eq(users.id, userId))
		.get();
	if (!user) throw new Error('Unknown account');
	const profile = getProfile(db, userId);
	const choices = listImageChoices(db, userId);

	const works: SnapshotWork[] = [];
	/** Identifier on the instance of each work, in the order of `works`. */
	const workIds: number[] = [];
	const indexes = new Map<string, number>();
	const index = (work: Work): number => {
		const key = imageKey(work.kind, work.externalId);
		const known = indexes.get(key);
		if (known !== undefined) return known;
		const year = work.year !== null && work.year >= 1800 && work.year <= 2200 ? work.year : null;
		works.push({
			kind: work.kind,
			id: Number(work.externalId),
			title: work.title.slice(0, 500),
			year,
			posterPath: picture(choices[key]?.poster ?? null) ?? picture(work.posterPath)
		});
		workIds.push(work.id);
		indexes.set(key, works.length - 1);
		return works.length - 1;
	};

	const favourites = listFavourites(db, userId).flatMap((work, slot) =>
		work ? [{ slot: slot + 1, work: index(work) }] : []
	);
	const entries = listDiaryEntries(db, userId);
	const pinned = new Set(pinnedReviews(entries).map((entry) => entry.id));
	const diary = entries.map((entry) => ({
		id: entry.id,
		work: index(entry.work),
		watchedOn: entry.watchedOn,
		season: entry.season,
		rating: entry.rating,
		liked: entry.liked,
		rewatch: entry.rewatch,
		review: entry.review.slice(0, 20_000),
		spoilers: entry.containsSpoilers,
		pinned: pinned.has(entry.id),
		tags: entry.tags.slice(0, 20).map((tag) => tag.slice(0, 50)),
		createdAt: entry.createdAt
	}));
	const watched = listWatched(db, userId)
		.reverse()
		.map((entry) => ({ work: index(entry.work), rating: entry.rating, liked: entry.liked }));
	const likes = listLiked(db, userId).map((entry) => index(entry.work));
	const watchlist = user.watchlistPrivate
		? []
		: listWatchlist(db, userId).map((item) => ({
				work: index(item.work),
				addedAt: day(item.addedAt)
			}));
	const summaries = listLists(db, userId);
	const pinnedListIds = new Set(pinnedLists(summaries).map((list) => list.id));
	const lists = summaries.flatMap((summary) => {
		const list = getList(db, userId, summary.id);
		if (!list) return [];
		return [
			{
				id: list.id,
				name: list.name.slice(0, 100),
				description: list.description.slice(0, 5_000),
				ranked: list.ranked,
				pinned: pinnedListIds.has(list.id),
				updatedAt: day(list.updatedAt),
				items: list.items.map((item) => ({
					work: index(item.work),
					note: item.note.slice(0, 1_000)
				}))
			}
		];
	});

	const facts = readFacts(db, workIds);
	const names = (values: string[], count: number) =>
		values.slice(0, count).map((value) => value.slice(0, 100));
	works.forEach((work, position) => {
		const known = facts.get(workIds[position] ?? 0);
		if (!known) return;
		const runtime = known.runtime;
		work.facts = {
			genres: names(known.genres, 10),
			directors: names(
				known.directors.map((person) => person.name),
				10
			),
			cast: names(
				known.cast.map((person) => person.name),
				8
			),
			studios: names(
				known.studios.map((studio) => studio.name),
				6
			),
			countries: known.countries.filter((code) => /^[A-Z]{2}$/.test(code)).slice(0, 10),
			runtime: runtime !== null && runtime > 0 && runtime <= 10_000 ? Math.round(runtime) : null
		};
	});

	return {
		version: snapshotVersion,
		name: user.username.slice(0, 50),
		bio: profile.bio.slice(0, 1_000),
		location: profile.location.slice(0, 100),
		ratingScale: user.ratingScale,
		bannerPath: picture(profile.bannerPath),
		links: profile.links,
		works,
		favourites,
		diary,
		watched,
		likes,
		watchlist,
		watchlistHidden: user.watchlistPrivate,
		stats: publicStats(db, userId),
		deleted: listDeletedEntries(db, userId).map((entry) => ({
			id: entry.id,
			title: entry.title.slice(0, 500),
			year: entry.year !== null && entry.year >= 1800 && entry.year <= 2200 ? entry.year : null,
			watchedOn: entry.watchedOn,
			deletedAt: entry.deletedAt.toISOString()
		})),
		lists
	};
}
