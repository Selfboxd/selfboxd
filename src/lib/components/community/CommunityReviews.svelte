<script lang="ts">
	import type { CommunityReview } from '#lib/catalog/community.js';
	import type { RatingScale } from '#lib/catalog/library.js';
	import Icon from '#lib/components/Icon.svelte';
	import RatingDisplay from '#lib/components/library/RatingDisplay.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { CommunityState } from './community.svelte.js';

	interface Props {
		community: CommunityState;
		scale: RatingScale;
	}

	let { community, scale }: Props = $props();

	const number = new Intl.NumberFormat(getLocale());
	let revealed = $state<string[]>([]);
	const found = $derived(community.status === 'ready' ? community.community : null);
</script>

{#snippet section(title: string, more: string, reviews: CommunityReview[])}
	<section class="community" aria-label={title}>
		<h2 class="section-title split">
			<span>{title}</span>
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the reviews on Letterboxd -->
			<a href={more} target="_blank" rel="noopener noreferrer">{m.letterboxd_more()}</a>
		</h2>
		{#if reviews.length === 0}
			<p class="quiet">{m.letterboxd_none()}</p>
		{:else}
			<ul>
				{#each reviews as review (review.url)}
					<li>
						<span class="avatar" aria-hidden="true">
							{#if review.avatar}<img src={review.avatar} alt="" loading="lazy" />{/if}
						</span>
						<div class="body">
							<p class="by">
								<span>
									{m.review_by({
										name: ''
									})}<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the review on Letterboxd --><a
										href={review.url}
										target="_blank"
										rel="noopener noreferrer"
									>
										{review.displayName}
									</a>
								</span>
								{#if review.rating !== null}<RatingDisplay rating={review.rating} {scale} />{/if}
								{#if review.comments > 0}
									<span class="comments">
										<Icon name="comment" filled />
										{number.format(review.comments)}
									</span>
								{/if}
							</p>
							{#if review.spoilers && !revealed.includes(review.url)}
								<button
									type="button"
									class="spoiler"
									onclick={() => (revealed = [...revealed, review.url])}
								>
									{m.letterboxd_spoilers()}
								</button>
							{:else}
								<div class="text">
									{#each review.text.split('\n\n') as paragraph, index (index)}<p>
											{paragraph}
										</p>{/each}
								</div>
							{/if}
							{#if review.likes > 0}
								<p class="likes">
									<Icon name="heart" filled />
									{m.letterboxd_likes({ count: number.format(review.likes) })}
								</p>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/snippet}

{#if community.status === 'loading'}
	<p class="quiet waiting" role="status">{m.letterboxd_loading()}</p>
{:else if community.status === 'paused'}
	<p class="quiet waiting">{m.letterboxd_paused()}</p>
{:else if community.status === 'unavailable'}
	<p class="quiet waiting">{m.letterboxd_unavailable()}</p>
{:else if found}
	{@render section(m.letterboxd_popular(), `${found.url}reviews/by/activity/`, found.popular)}
	{@render section(m.letterboxd_recent(), `${found.url}reviews/by/added/`, found.recent)}
{/if}

<style>
	.community {
		margin-top: var(--space-12);
	}

	.waiting {
		margin-top: var(--space-12);
	}

	.split {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
	}

	.split a {
		color: var(--color-text-muted);
		font-size: var(--font-size-small);
	}

	.split a:hover {
		color: var(--color-heading);
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		display: grid;
		grid-template-columns: var(--community-avatar) minmax(0, 1fr);
		gap: var(--space-6);
		align-items: start;
		padding: var(--space-6) 0;
	}

	li + li {
		border-top: 1px solid var(--color-border);
	}

	.avatar {
		overflow: hidden;
		width: var(--community-avatar);
		border-radius: 50%;
		aspect-ratio: 1;
		background: var(--color-surface-raised);
		box-shadow: var(--shadow-poster-frame);
	}

	.avatar img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.by {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-3);
		align-items: center;
		color: var(--color-text-muted);
		font-size: var(--font-size-body);
	}

	.by a {
		margin-inline-start: 0.25em;
		color: var(--color-text-strong);
		font-weight: 700;
	}

	.by a:hover {
		color: var(--color-link-hover);
	}

	.comments {
		display: inline-flex;
		gap: var(--space-1);
		align-items: center;
	}

	.text {
		display: -webkit-box;
		overflow: hidden;
		margin-top: var(--space-4);
		color: var(--color-text-panel);
		font-family: var(--font-heading);
		font-size: var(--font-size-prose);
		line-height: 1.65;
		overflow-wrap: anywhere;
		white-space: pre-line;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 10;
		line-clamp: 10;
	}

	.text p + p {
		margin-top: var(--space-3);
	}

	.spoiler {
		margin-top: var(--space-4);
		padding: 0;
		border: 0;
		background: none;
		color: var(--color-text-muted);
		font: inherit;
		text-decoration: underline;
		cursor: pointer;
	}

	.likes {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		margin-top: var(--space-4);
		color: var(--color-text-muted);
		font-size: var(--font-size-body);
	}

	.quiet {
		color: var(--color-text-muted);
		font-size: var(--font-size-control);
	}
</style>
