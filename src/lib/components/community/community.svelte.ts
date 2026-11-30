import type { Community } from '#lib/catalog/community.js';

export type CommunityState =
	| { status: 'loading' }
	| { status: 'ready'; community: Community }
	| { status: 'missing' | 'paused' | 'unavailable' };

/** Asks the instance what Letterboxd members think of a film. */
export async function loadCommunity(address: string): Promise<CommunityState> {
	try {
		const response = await fetch(address);
		if (response.ok) return { status: 'ready', community: (await response.json()) as Community };
		const body = (await response.json().catch(() => ({}))) as { error?: string };
		if (response.status === 404) return { status: 'missing' };
		return { status: body.error === 'paused' ? 'paused' : 'unavailable' };
	} catch {
		return { status: 'unavailable' };
	}
}
