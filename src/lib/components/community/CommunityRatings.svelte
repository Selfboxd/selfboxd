<script lang="ts">
	import type { RatingScale } from '#lib/catalog/library.js';
	import RatingHistogram from '#lib/components/profile/RatingHistogram.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { CommunityState } from './community.svelte.js';

	interface Props {
		community: CommunityState;
		scale: RatingScale;
	}

	let { community, scale }: Props = $props();

	const compact = new Intl.NumberFormat(getLocale(), { notation: 'compact' });
	const decimal = new Intl.NumberFormat(getLocale(), {
		minimumFractionDigits: 1,
		maximumFractionDigits: 1
	});
</script>

{#if community.status === 'ready'}
	{@const { community: found } = community}
	{@const total = found.ratings.reduce((sum, count) => sum + count, 0)}
	<section class="community" aria-label={m.letterboxd_ratings()}>
		<header>
			<h2>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the page of the film on Letterboxd -->
				<a href={found.url} target="_blank" rel="noopener noreferrer">
					{m.letterboxd_ratings()}
				</a>
			</h2>
			{#if total > 0}<span>{m.letterboxd_rating_count({ count: compact.format(total) })}</span>{/if}
		</header>
		{#if found.average !== null}
			<p class="average">
				{scale === 'ten' ? decimal.format(found.average) : decimal.format(found.average / 2)}<span>
					{scale === 'ten' ? '/10' : '/5'}
				</span>
			</p>
		{/if}
		{#if total > 0}<RatingHistogram counts={found.ratings} {scale} />{/if}
	</section>
{/if}

<style>
	.community {
		margin-top: var(--space-6);
	}

	header {
		display: flex;
		gap: var(--space-2);
		align-items: baseline;
		justify-content: space-between;
		margin-bottom: var(--space-3);
		padding-bottom: var(--space-1);
		border-bottom: 1px solid var(--color-border);
		color: var(--color-text-muted);
		font-size: var(--font-size-small);
	}

	h2 {
		font-family: var(--font-body);
		font-size: var(--font-size-control);
		font-weight: 400;
		letter-spacing: var(--letter-spacing-caps);
		text-transform: uppercase;
	}

	h2 a {
		color: var(--color-text);
	}

	h2 a:hover {
		color: var(--color-link-hover);
	}

	.average {
		margin-bottom: var(--space-2);
		color: var(--color-text);
		font-size: var(--font-size-title);
		font-weight: 300;
		text-align: end;
	}

	.average span {
		font-size: var(--font-size-body);
	}
</style>
