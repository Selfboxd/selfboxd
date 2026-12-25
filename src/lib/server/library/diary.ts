import { and, desc, eq, inArray, lt } from 'drizzle-orm';
import type { DiaryEntry, SeriesStatus } from '../../catalog/library';
import type { AppDatabase, DatabaseExecutor } from '../db/connection';
import { deletedEntries, diaryEntries, diaryEntryTags, tags, works } from '../db/schema';
import { removeFromWatchlist, writeState } from './states';
import { deleteUnusedTags, resolveTagIds } from './tags';

export interface DiaryEntryInput {
	watchedOn: string;
	/** Season of a series, or `null` for a film or a whole series. */
	season: number | null;
	/** Where the account stands with a series after this viewing; `null` keeps it unchanged. */
	status: SeriesStatus | null;
	rating: number | null;
	liked: boolean;
	rewatch: boolean;
	review: string;
	containsSpoilers: boolean;
	tags: string[];
}

function replaceEntryTags(db: DatabaseExecutor, userId: number, entryId: number, names: string[]) {
	db.delete(diaryEntryTags).where(eq(diaryEntryTags.entryId, entryId)).run();
	const tagIds = resolveTagIds(db, userId, 'diary', names);
	if (tagIds.length > 0) {
		db.insert(diaryEntryTags)
			.values(tagIds.map((tagId) => ({ entryId, tagId })))
			.run();
	}
	deleteUnusedTags(db, userId);
}

/**
 * Marks the work as watched and copies the rating and like of an entry to it. An entry about one
 * season of a series stands on its own: it leaves the rating and like of the whole series alone.
 */
function applyEntryToState(
	db: DatabaseExecutor,
	userId: number,
	workId: number,
	input: DiaryEntryInput
) {
	const whole = input.season === null;
	writeState(db, userId, workId, {
		watched: true,
		...(whole ? { liked: input.liked } : {}),
		...(whole && input.rating !== null ? { rating: input.rating } : {}),
		...(input.status === null ? {} : { status: input.status })
	});
	removeFromWatchlist(db, userId, workId);
}

function entryValues(input: DiaryEntryInput) {
	return {
		watchedOn: input.watchedOn,
		season: input.season,
		rating: input.rating,
		liked: input.liked,
		rewatch: input.rewatch,
		review: input.review,
		containsSpoilers: input.containsSpoilers
	};
}

/** Logs a viewing of a work in the diary of an account and returns the new entry identifier. */
export function createDiaryEntry(
	db: AppDatabase,
	userId: number,
	workId: number,
	input: DiaryEntryInput,
	now = new Date()
): number {
	return db.transaction((transaction) => {
		const entry = transaction
			.insert(diaryEntries)
			.values({ userId, workId, ...entryValues(input), createdAt: now })
			.returning({ id: diaryEntries.id })
			.get();
		replaceEntryTags(transaction, userId, entry.id, input.tags);
		applyEntryToState(transaction, userId, workId, input);
		return entry.id;
	});
}

/** Updates an entry of an account. Returns `false` when the account has no such entry. */
export function updateDiaryEntry(
	db: AppDatabase,
	userId: number,
	entryId: number,
	input: DiaryEntryInput
): boolean {
	return db.transaction((transaction) => {
		const [entry] = transaction
			.update(diaryEntries)
			.set(entryValues(input))
			.where(and(eq(diaryEntries.id, entryId), eq(diaryEntries.userId, userId)))
			.returning({ workId: diaryEntries.workId })
			.all();
		if (!entry) return false;
		replaceEntryTags(transaction, userId, entryId, input.tags);
		applyEntryToState(transaction, userId, entry.workId, input);
		return true;
	});
}

/** Deletes an entry of an account. Returns `false` when the account has no such entry. */
export function deleteDiaryEntry(
	db: AppDatabase,
	userId: number,
	entryId: number,
	now = new Date()
): boolean {
	return db.transaction((transaction) => {
		const owned = transaction
			.select({ entry: diaryEntries, work: works })
			.from(diaryEntries)
			.innerJoin(works, eq(diaryEntries.workId, works.id))
			.where(and(eq(diaryEntries.id, entryId), eq(diaryEntries.userId, userId)))
			.get();
		if (owned) {
			transaction
				.insert(deletedEntries)
				.values({
					id: owned.entry.id,
					userId,
					title: owned.work.title,
					year: owned.work.year,
					watchedOn: owned.entry.watchedOn,
					deletedAt: now
				})
				.onConflictDoNothing()
				.run();
		}
		const result = transaction
			.delete(diaryEntries)
			.where(and(eq(diaryEntries.id, entryId), eq(diaryEntries.userId, userId)))
			.run();
		deleteUnusedTags(transaction, userId);
		return result.changes > 0;
	});
}

function tagsByEntry(db: DatabaseExecutor, entryIds: number[]): Map<number, string[]> {
	const names = new Map<number, string[]>();
	if (entryIds.length === 0) return names;
	const rows = db
		.select({ entryId: diaryEntryTags.entryId, name: tags.name })
		.from(diaryEntryTags)
		.innerJoin(tags, eq(diaryEntryTags.tagId, tags.id))
		.where(inArray(diaryEntryTags.entryId, entryIds))
		.orderBy(tags.name)
		.all();
	for (const row of rows) names.set(row.entryId, [...(names.get(row.entryId) ?? []), row.name]);
	return names;
}

type EntryRow = { entry: typeof diaryEntries.$inferSelect; work: typeof works.$inferSelect };

function toEntries(db: DatabaseExecutor, rows: EntryRow[]): DiaryEntry[] {
	const names = tagsByEntry(
		db,
		rows.map((row) => row.entry.id)
	);
	return rows.map(({ entry, work }) => ({
		id: entry.id,
		work,
		watchedOn: entry.watchedOn,
		season: entry.season,
		rating: entry.rating,
		liked: entry.liked,
		rewatch: entry.rewatch,
		review: entry.review,
		containsSpoilers: entry.containsSpoilers,
		tags: names.get(entry.id) ?? [],
		createdAt: entry.createdAt.toISOString()
	}));
}

/** Diary entries of an account, most recent viewing first, optionally for one work. */
export function listDiaryEntries(
	db: DatabaseExecutor,
	userId: number,
	workId?: number
): DiaryEntry[] {
	const ofUser = eq(diaryEntries.userId, userId);
	const rows = db
		.select({ entry: diaryEntries, work: works })
		.from(diaryEntries)
		.innerJoin(works, eq(diaryEntries.workId, works.id))
		.where(workId === undefined ? ofUser : and(ofUser, eq(diaryEntries.workId, workId)))
		.orderBy(desc(diaryEntries.watchedOn), desc(diaryEntries.id))
		.all();
	return toEntries(db, rows);
}

/** One diary entry of an account, or `undefined` when the account has no such entry. */
export function getDiaryEntry(
	db: DatabaseExecutor,
	userId: number,
	entryId: number
): DiaryEntry | undefined {
	const rows = db
		.select({ entry: diaryEntries, work: works })
		.from(diaryEntries)
		.innerJoin(works, eq(diaryEntries.workId, works.id))
		.where(and(eq(diaryEntries.id, entryId), eq(diaryEntries.userId, userId)))
		.all();
	return toEntries(db, rows)[0];
}

/** How long a deleted entry stays known, so that readers of the feed hear of it. */
export const deletedEntryLifetime = 30 * 24 * 60 * 60 * 1000;

/** Entries of an account deleted lately, forgetting the older ones. */
export function listDeletedEntries(db: DatabaseExecutor, userId: number, now = new Date()) {
	const since = new Date(now.getTime() - deletedEntryLifetime);
	db.delete(deletedEntries).where(lt(deletedEntries.deletedAt, since)).run();
	return db
		.select()
		.from(deletedEntries)
		.where(eq(deletedEntries.userId, userId))
		.orderBy(desc(deletedEntries.deletedAt))
		.all();
}
