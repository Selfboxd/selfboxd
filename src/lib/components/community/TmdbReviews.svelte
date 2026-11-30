<script lang="ts">
	import type { CommunityReview } from '#lib/catalog/community.js';
	import type { RatingScale } from '#lib/catalog/library.js';
	import { m } from '#lib/paraglide/messages.js';
	import ReviewList from './ReviewList.svelte';

	interface Props {
		/** Endpoint of the instance answering with the TMDB reviews of the work. */
		address: string;
		scale: RatingScale;
	}

	let { address, scale }: Props = $props();

	let loaded = $state<{ reviews: CommunityReview[]; url: string } | null>(null);

	$effect(() => {
		const wanted = address;
		let current = true;
		loaded = null;
		void fetch(wanted)
			.then(async (response) =>
				response.ok
					? ((await response.json()) as { reviews: CommunityReview[]; url: string })
					: null
			)
			.catch(() => null)
			.then((body) => {
				if (current) loaded = body;
			});
		return () => {
			current = false;
		};
	});
</script>

{#if loaded && loaded.reviews.length > 0}
	<ReviewList
		title={m.tmdb_reviews()}
		more={loaded.url}
		moreLabel={m.tmdb_reviews_more()}
		reviews={loaded.reviews}
		{scale}
	/>
{/if}
