import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/connection';
import { assistantKeys, users } from '../db/schema';
import type { User } from '../auth/users';

export type AssistantKey = typeof assistantKeys.$inferSelect;

export const assistantKeyNameMaxLength = 60;
/** Most keys one account may hold. */
export const assistantKeyLimit = 10;
/** Start of every key, which tells it apart from a session token. */
export const assistantKeyPrefix = 'sbxd_mcp_';

/** Minimum time between two updates of the last-use date of a key. */
const refreshInterval = 60 * 1000;

function hashToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

export interface CreatedAssistantKey {
	/** The secret handed to the assistant. Only its hash is stored. */
	token: string;
	key: AssistantKey;
}

/** Creates a key for an account, or returns `undefined` once the account holds too many. */
export function createAssistantKey(
	db: AppDatabase,
	input: { userId: number; name: string; canWrite: boolean },
	now = new Date()
): CreatedAssistantKey | undefined {
	if (listAssistantKeys(db, input.userId).length >= assistantKeyLimit) return undefined;
	const token = `${assistantKeyPrefix}${randomBytes(32).toString('base64url')}`;
	const key = db
		.insert(assistantKeys)
		.values({
			tokenHash: hashToken(token),
			userId: input.userId,
			name: input.name.trim().slice(0, assistantKeyNameMaxLength),
			canWrite: input.canWrite,
			createdAt: now
		})
		.returning()
		.get();
	return { token, key };
}

/** Keys of an account, the latest first. */
export function listAssistantKeys(db: AppDatabase, userId: number): AssistantKey[] {
	return db
		.select()
		.from(assistantKeys)
		.where(eq(assistantKeys.userId, userId))
		.orderBy(desc(assistantKeys.createdAt), desc(assistantKeys.id))
		.all();
}

/** Deletes a key of an account. Returns `false` when the account has no such key. */
export function revokeAssistantKey(db: AppDatabase, userId: number, keyId: number): boolean {
	const result = db
		.delete(assistantKeys)
		.where(and(eq(assistantKeys.id, keyId), eq(assistantKeys.userId, userId)))
		.run();
	return result.changes > 0;
}

export interface AssistantAccess {
	key: AssistantKey;
	user: User;
}

/** Resolves a token to its key and account, noting that the key was used. */
export function findAssistantKey(
	db: AppDatabase,
	token: string,
	now = new Date()
): AssistantAccess | undefined {
	if (!token.startsWith(assistantKeyPrefix)) return undefined;
	const row = db
		.select({ key: assistantKeys, user: users })
		.from(assistantKeys)
		.innerJoin(users, eq(assistantKeys.userId, users.id))
		.where(eq(assistantKeys.tokenHash, hashToken(token)))
		.get();
	if (!row) return undefined;
	const lastUsed = row.key.lastUsedAt?.getTime() ?? 0;
	if (now.getTime() - lastUsed >= refreshInterval) {
		db.update(assistantKeys).set({ lastUsedAt: now }).where(eq(assistantKeys.id, row.key.id)).run();
	}
	return row;
}
