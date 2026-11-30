<script lang="ts">
	import type { RatingScale } from '#lib/catalog/library.js';
	import { m } from '#lib/paraglide/messages.js';
	import ReviewList from './ReviewList.svelte';
	import type { CommunityState } from './community.svelte.js';

	interface Props {
		community: CommunityState;
		scale: RatingScale;
	}

	let { community, scale }: Props = $props();

	const found = $derived(community.status === 'ready' ? community.community : null);
</script>

{#if community.status === 'loading'}
	<p class="quiet" role="status">{m.letterboxd_loading()}</p>
{:else if community.status === 'paused'}
	<p class="quiet">{m.letterboxd_paused()}</p>
{:else if community.status === 'unavailable'}
	<p class="quiet">{m.letterboxd_unavailable()}</p>
{:else if found}
	<ReviewList
		title={m.letterboxd_popular()}
		more="{found.url}reviews/by/activity/"
		moreLabel={m.letterboxd_more()}
		reviews={found.popular}
		{scale}
	/>
	<ReviewList
		title={m.letterboxd_recent()}
		more="{found.url}reviews/by/added/"
		moreLabel={m.letterboxd_more()}
		reviews={found.recent}
		{scale}
	/>
{/if}

<style>
	.quiet {
		margin-top: var(--space-12);
		color: var(--color-text-muted);
		font-size: var(--font-size-control);
	}
</style>
