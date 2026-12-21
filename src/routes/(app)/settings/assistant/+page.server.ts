import { fail } from '@sveltejs/kit';
import { formText } from '#lib/server/auth/forms.js';
import { requireUser } from '#lib/server/auth/guards.js';
import { getDatabase } from '#lib/server/db/index.js';
import {
	assistantKeyNameMaxLength,
	createAssistantKey,
	listAssistantKeys,
	revokeAssistantKey
} from '#lib/server/mcp/keys.js';
import { profileUrl } from '#lib/server/public/platform.js';
import { getPublicProfile } from '#lib/server/public/profile.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	const { user } = requireUser(locals);
	const profile = getPublicProfile(getDatabase(), user.id);
	return {
		address: `${url.origin}/mcp`,
		/** Server of the public profile on the platform: its address, or why there is none. */
		publicServer: !profile
			? ('off' as const)
			: profile.accessCode !== null
				? ('locked' as const)
				: { address: `${profileUrl(profile.handle)}/mcp` },
		nameMaxLength: assistantKeyNameMaxLength,
		keys: listAssistantKeys(getDatabase(), user.id).map((key) => ({
			id: key.id,
			name: key.name,
			canWrite: key.canWrite,
			createdAt: key.createdAt,
			lastUsedAt: key.lastUsedAt
		}))
	};
};

export const actions: Actions = {
	create: async ({ locals, request }) => {
		const { user } = requireUser(locals);
		const form = await request.formData();
		const name = formText(form, 'name').trim();
		const access = formText(form, 'access');
		if (name === '' || name.length > assistantKeyNameMaxLength) {
			return fail(400, { action: 'create' as const, error: 'assistant_name_invalid' as const });
		}
		if (access !== 'read' && access !== 'write') {
			return fail(400, { action: 'create' as const, error: 'invalid_request' as const });
		}
		const created = createAssistantKey(getDatabase(), {
			userId: user.id,
			name,
			canWrite: access === 'write'
		});
		if (!created) {
			return fail(400, { action: 'create' as const, error: 'assistant_too_many' as const });
		}
		return { action: 'create' as const, token: created.token, name: created.key.name };
	},

	revoke: async ({ locals, request }) => {
		const { user } = requireUser(locals);
		const keyId = Number(formText(await request.formData(), 'keyId'));
		if (!Number.isInteger(keyId) || !revokeAssistantKey(getDatabase(), user.id, keyId)) {
			return fail(404, { action: 'revoke' as const, error: 'not_found' as const });
		}
		return { action: 'revoke' as const };
	}
};
