import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createUser, type User } from '../auth/users';
import { assistantKeys } from '../db/schema';
import { createTestDatabase, type TestDatabase } from '../testing/database';
import {
	assistantKeyLimit,
	assistantKeyPrefix,
	createAssistantKey,
	findAssistantKey,
	listAssistantKeys,
	revokeAssistantKey
} from './keys';

describe('assistant keys', () => {
	let database: TestDatabase;
	let ada: User;
	let grace: User;

	beforeEach(async () => {
		database = createTestDatabase();
		const created = await Promise.all(
			['ada', 'grace'].map((username) =>
				createUser(database.db, { username, password: 'password-1', isAdmin: false })
			)
		);
		[ada, grace] = created as [User, User];
	});

	afterEach(() => {
		database.cleanup();
	});

	it('hands out a secret once and stores only its hash', () => {
		const created = createAssistantKey(database.db, {
			userId: ada.id,
			name: '  Le Chat  ',
			canWrite: true
		});
		expect(created?.token.startsWith(assistantKeyPrefix)).toBe(true);
		expect(created?.key.name).toBe('Le Chat');
		const stored = database.db.select().from(assistantKeys).all();
		expect(JSON.stringify(stored)).not.toContain(created?.token);
	});

	it('resolves a secret to its account and notes its use', () => {
		const created = createAssistantKey(database.db, { userId: ada.id, name: 'a', canWrite: false });
		const now = new Date('2026-05-01T10:00:00Z');
		const access = findAssistantKey(database.db, created?.token ?? '', now);
		expect(access?.user.id).toBe(ada.id);
		expect(access?.key.canWrite).toBe(false);
		expect(listAssistantKeys(database.db, ada.id)[0]?.lastUsedAt).toEqual(now);
	});

	it('knows no secret it did not hand out', () => {
		createAssistantKey(database.db, { userId: ada.id, name: 'a', canWrite: true });
		expect(findAssistantKey(database.db, `${assistantKeyPrefix}nope`)).toBeUndefined();
		expect(findAssistantKey(database.db, 'nope')).toBeUndefined();
	});

	it('lets only the owner revoke a key, which then stops working', () => {
		const created = createAssistantKey(database.db, { userId: ada.id, name: 'a', canWrite: true });
		const id = created?.key.id ?? 0;
		expect(revokeAssistantKey(database.db, grace.id, id)).toBe(false);
		expect(findAssistantKey(database.db, created?.token ?? '')).toBeDefined();
		expect(revokeAssistantKey(database.db, ada.id, id)).toBe(true);
		expect(findAssistantKey(database.db, created?.token ?? '')).toBeUndefined();
		expect(listAssistantKeys(database.db, ada.id)).toEqual([]);
	});

	it('caps the keys of one account', () => {
		for (let index = 0; index < assistantKeyLimit; index += 1) {
			expect(
				createAssistantKey(database.db, { userId: ada.id, name: String(index), canWrite: true })
			).toBeDefined();
		}
		expect(
			createAssistantKey(database.db, { userId: ada.id, name: 'more', canWrite: true })
		).toBeUndefined();
		expect(
			createAssistantKey(database.db, { userId: grace.id, name: 'a', canWrite: true })
		).toBeDefined();
	});
});
