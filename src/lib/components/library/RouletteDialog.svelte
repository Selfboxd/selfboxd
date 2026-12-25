<script lang="ts">
	import { resolve } from '$app/paths';
	import type { ListEntry } from '#lib/catalog/list-view.js';
	import Icon from '#lib/components/Icon.svelte';
	import { tmdbImage } from '#lib/images.js';
	import { m } from '#lib/paraglide/messages.js';
	import { workRoute } from '#lib/paths.js';
	import { buildReel, drawIndex, reelStop } from './roulette';

	interface Props {
		/** Set to `true` to open the dialog and spin; reset when the dialog closes. */
		open: boolean;
		/** Works the roulette draws from, as the list shows them. */
		entries: ListEntry[];
		/** Whether the place of each work in the list is meaningful. */
		ranked: boolean;
	}

	let { open = $bindable(), entries, ranked }: Props = $props();

	/** Length of a spin, in milliseconds. */
	const spinDuration = 4200;
	/** Length of the last move that centres the drawn poster, in milliseconds. */
	const settleDuration = 260;

	let dialog: HTMLDialogElement | undefined = $state();
	let viewport: HTMLDivElement | undefined = $state();
	let track: HTMLOListElement | undefined = $state();
	let unwatchedOnly = $state(false);
	let reel = $state<ListEntry[]>([]);
	let winner = $state<ListEntry | null>(null);
	let spinning = $state(false);
	let animation: Animation | undefined;

	const id = $props.id();
	const hasWatched = $derived(entries.some((entry) => entry.watched));
	const pool = $derived(unwatchedOnly ? entries.filter((entry) => !entry.watched) : entries);

	$effect(() => {
		if (!open || !dialog || dialog.open) return;
		dialog.showModal();
		void spin();
	});

	function keyOf(entry: ListEntry): string {
		return `${entry.film.kind ?? 'film'}:${String(entry.film.id)}`;
	}

	function reducedMotion(): boolean {
		return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	}

	/** Distance the reel moves so that the poster at `index` sits under the marker. */
	function offsetOf(index: number, jitter = 0): number {
		const item = track?.children[index];
		if (!(item instanceof HTMLElement) || !viewport) return 0;
		return item.offsetLeft + item.offsetWidth * (0.5 + jitter) - viewport.clientWidth / 2;
	}

	async function spin() {
		animation?.cancel();
		winner = null;
		const drawn = pool[drawIndex(pool.length, Math.random)];
		if (!drawn) {
			reel = [];
			return;
		}
		reel = buildReel(pool, drawn, Math.random);
		spinning = true;
		await Promise.resolve();
		await new Promise(requestAnimationFrame);
		if (!track) return;

		const still = reducedMotion();
		const jitter = still ? 0 : (Math.random() - 0.5) * 0.7;
		const passing = offsetOf(reelStop, jitter);
		const centred = offsetOf(reelStop);
		animation = track.animate(
			[
				{ transform: 'translateX(0)', filter: 'blur(0)' },
				{ transform: `translateX(${String(-passing * 0.35)}px)`, filter: 'blur(2px)', offset: 0.2 },
				{ transform: `translateX(${String(-passing)}px)`, filter: 'blur(0)' }
			],
			{
				duration: still ? 0 : spinDuration,
				easing: 'cubic-bezier(0.12, 0.72, 0.1, 1)',
				fill: 'forwards'
			}
		);
		try {
			await animation.finished;
			animation = track.animate(
				[
					{ transform: `translateX(${String(-passing)}px)` },
					{ transform: `translateX(${String(-centred)}px)` }
				],
				{ duration: still ? 0 : settleDuration, easing: 'ease-out', fill: 'forwards' }
			);
			await animation.finished;
		} catch {
			return;
		}
		spinning = false;
		winner = drawn;
	}
</script>

<dialog
	bind:this={dialog}
	aria-labelledby="{id}-title"
	onclose={() => {
		animation?.cancel();
		spinning = false;
		open = false;
	}}
>
	<header>
		<h2 id="{id}-title">
			<Icon name="shuffle" />
			{m.roulette_title()}
		</h2>
		<button
			class="close"
			type="button"
			aria-label={m.dialog_close()}
			onclick={() => dialog?.close()}
		>
			<Icon name="close" />
		</button>
	</header>

	<div class="stage">
		{#if pool.length === 0}
			<p class="empty">{m.roulette_empty()}</p>
		{:else}
			<div class="viewport" class:spinning bind:this={viewport}>
				<span class="marker top" aria-hidden="true"></span>
				<span class="marker bottom" aria-hidden="true"></span>
				<ol class="reel" aria-hidden="true" bind:this={track}>
					{#each reel as entry, index (index)}
						<li class:won={winner !== null && index === reelStop}>
							{#if entry.film.posterPath}
								<img src={tmdbImage(entry.film.posterPath, 'w342')} alt="" />
							{:else}
								<span class="placeholder">{entry.film.title}</span>
							{/if}
						</li>
					{/each}
				</ol>
			</div>
		{/if}

		<div class="result" aria-live="polite">
			{#if spinning}
				<p class="drawing">{m.roulette_drawing()}</p>
			{:else if winner}
				{#key keyOf(winner)}
					<div class="winner">
						<p class="kicker">
							{ranked ? m.roulette_position({ position: winner.position }) : m.roulette_drawn()}
						</p>
						<h3>
							<a
								href={resolve(workRoute(winner.film.kind ?? 'film'), {
									id: String(winner.film.id)
								})}
							>
								{winner.film.title}
							</a>
							{#if winner.film.year}<span class="year">{winner.film.year}</span>{/if}
						</h3>
						{#if winner.watched}
							<p class="seen"><Icon name="eye" /> {m.roulette_seen()}</p>
						{/if}
						{#if winner.note}<p class="note">{winner.note}</p>{/if}
					</div>
				{/key}
			{/if}
		</div>
	</div>

	<footer>
		{#if hasWatched}
			<label class="option">
				<input type="checkbox" bind:checked={unwatchedOnly} disabled={spinning} />
				{m.roulette_unwatched_only()}
			</label>
		{/if}
		<div class="buttons">
			{#if winner}
				<a
					class="button button-primary"
					href={resolve(workRoute(winner.film.kind ?? 'film'), { id: String(winner.film.id) })}
				>
					{winner.film.kind === 'series' ? m.roulette_go_series() : m.roulette_go_film()}
				</a>
			{/if}
			<button
				type="button"
				class="button"
				class:button-primary={!winner}
				disabled={spinning || pool.length === 0}
				onclick={() => void spin()}
			>
				<Icon name="shuffle" />
				{winner ? m.roulette_again() : m.roulette_spin()}
			</button>
		</div>
	</footer>
</dialog>

<style>
	dialog {
		width: min(100% - var(--space-8), var(--roulette-width));
		padding: 0;
		overflow: hidden;
		border: 0;
		border-radius: var(--radius-medium);
		background: var(--color-dialog);
		box-shadow: var(--shadow-dialog);
		color: var(--color-text-strong);
	}

	dialog::backdrop {
		background: var(--color-scrim);
		backdrop-filter: blur(var(--blur-backdrop));
	}

	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: var(--space-3) var(--space-4);
		border-bottom: 1px solid var(--color-dialog-divider);
	}

	h2 {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		color: var(--color-text-strong);
		font-family: var(--font-body);
		font-size: var(--font-size-large);
		font-weight: 400;
	}

	h2 :global(.icon) {
		color: var(--color-highlight);
	}

	.close {
		display: flex;
		padding: var(--space-1);
		border: 0;
		background: none;
		color: var(--color-text-strong);
		font-size: var(--font-size-large);
		cursor: pointer;
	}

	.stage {
		background: var(--color-background);
	}

	.viewport {
		position: relative;
		overflow: hidden;
		padding: var(--space-6) 0;
		mask-image: linear-gradient(
			to right,
			transparent,
			black var(--roulette-fade),
			black calc(100% - var(--roulette-fade)),
			transparent
		);
	}

	.marker {
		position: absolute;
		z-index: 1;
		left: 50%;
		width: 0;
		height: 0;
		border-inline: var(--space-2) solid transparent;
		transform: translateX(-50%);
	}

	.marker.top {
		top: var(--space-2);
		border-top: var(--space-3) solid var(--color-highlight);
	}

	.marker.bottom {
		bottom: var(--space-2);
		border-bottom: var(--space-3) solid var(--color-highlight);
	}

	.reel {
		display: flex;
		gap: var(--space-3);
		width: max-content;
		padding-inline: 50%;
		list-style: none;
		will-change: transform;
	}

	.reel li {
		position: relative;
		flex: none;
		overflow: hidden;
		width: var(--poster-list);
		aspect-ratio: 2 / 3;
		border-radius: var(--radius-medium);
		background: var(--color-panel);
		box-shadow: var(--shadow-poster);
		transition:
			transform var(--duration-medium) var(--ease-out),
			opacity var(--duration-medium) var(--ease-out);
	}

	.reel li::after {
		position: absolute;
		inset: 0;
		border-radius: inherit;
		box-shadow: var(--shadow-poster-frame);
		content: '';
	}

	.reel img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.placeholder {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 100%;
		padding: var(--space-2);
		color: var(--color-text);
		font-size: var(--font-size-small);
		text-align: center;
	}

	.viewport:has(.won) li:not(.won) {
		opacity: 0.45;
	}

	.reel li.won {
		z-index: 1;
		transform: scale(1.08);
	}

	.reel li.won::after {
		box-shadow: var(--shadow-poster-hover);
	}

	.result {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: var(--roulette-result-height);
		padding: 0 var(--space-4) var(--space-6);
		text-align: center;
	}

	.drawing {
		color: var(--color-text-muted);
		font-size: var(--font-size-small);
		letter-spacing: var(--letter-spacing-caps);
		text-transform: uppercase;
	}

	.winner {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		align-items: center;
		animation: reveal var(--duration-medium) var(--ease-out) both;
	}

	.kicker {
		color: var(--color-highlight);
		font-size: var(--font-size-micro);
		letter-spacing: var(--letter-spacing-caps);
		text-transform: uppercase;
	}

	h3 {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: baseline;
		justify-content: center;
		font-family: var(--font-heading);
		font-size: var(--font-size-heading);
		font-weight: 700;
	}

	h3 a {
		color: var(--color-heading);
	}

	h3 a:hover {
		color: var(--color-link-hover);
	}

	.year {
		color: var(--color-text);
		font-family: var(--font-body);
		font-size: var(--font-size-body);
		font-weight: 300;
	}

	.seen {
		display: flex;
		gap: var(--space-1);
		align-items: center;
		color: var(--color-text);
		font-size: var(--font-size-small);
	}

	.seen :global(.icon) {
		color: var(--color-highlight);
	}

	.note {
		max-width: 32rem;
		color: var(--color-text);
		font-size: var(--font-size-body);
		font-style: italic;
	}

	.empty {
		padding: var(--space-12) var(--space-4);
		color: var(--color-text);
		text-align: center;
	}

	footer {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		align-items: center;
		justify-content: space-between;
		padding: var(--space-3) var(--space-4);
		border-top: 1px solid var(--color-dialog-divider);
		background: var(--color-dialog-footer);
	}

	.option {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		color: var(--color-text-panel);
		font-size: var(--font-size-control);
		cursor: pointer;
	}

	.buttons {
		display: flex;
		gap: var(--space-2);
		margin-inline-start: auto;
	}

	.buttons .button {
		display: inline-flex;
		gap: var(--space-2);
		align-items: center;
	}

	@keyframes reveal {
		from {
			opacity: 0;
			transform: translateY(var(--space-2));
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.winner,
		.reel li {
			animation: none;
			transition: none;
		}
	}
</style>
