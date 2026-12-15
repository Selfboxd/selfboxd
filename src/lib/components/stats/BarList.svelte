<script lang="ts">
	interface Row {
		name: string;
		value: number;
		/** Text shown at the end of the row. */
		display: string;
		/** Page the row opens, when there is one. */
		href?: string | null;
	}

	interface Props {
		rows: Row[];
		label: string;
		/** Value of a full bar, the highest row when left out. */
		scale?: number | undefined;
		/** Accent colour of the bars. */
		tone?: 'orange' | 'blue';
	}

	let { rows, label, scale, tone = 'blue' }: Props = $props();

	const highest = $derived(scale ?? Math.max(1, ...rows.map((row) => row.value)));
</script>

{#snippet line(row: Row)}
	<span class="name">{row.name}</span>
	<span class="value">{row.display}</span>
	<svg viewBox="0 0 100 2" preserveAspectRatio="none" aria-hidden="true">
		<line
			class="fill"
			x1="0"
			y1="1"
			x2={Math.max(1, (row.value / highest) * 100)}
			y2="1"
			stroke-opacity={0.35 + 0.65 * Math.min(1, row.value / highest)}
		/>
	</svg>
{/snippet}

<ol class="list {tone}" aria-label={label}>
	{#each rows as row, index (index)}
		<li>
			{#if row.href}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built by the page from resolved routes -->
				<a class="row" href={row.href}>{@render line(row)}</a>
			{:else}
				<span class="row">{@render line(row)}</span>
			{/if}
		</li>
	{/each}
</ol>

<style>
	.list {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: var(--space-1) var(--space-3);
		align-items: baseline;
		color: var(--color-text-panel);
		font-size: var(--font-size-control);
	}

	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.value {
		color: var(--color-text-muted);
		font-size: var(--font-size-small);
		font-variant-numeric: tabular-nums;
	}

	svg {
		display: block;
		overflow: hidden;
		grid-column: 1 / -1;
		width: 100%;
		height: var(--stats-line-height);
		border-radius: var(--stats-line-height);
		background: var(--color-stat-track);
	}

	.orange {
		--tone: var(--color-stats-orange);
	}

	.blue {
		--tone: var(--color-stats-blue);
	}

	.fill {
		stroke: var(--tone);
		stroke-linecap: round;
		stroke-width: var(--stats-line-height);
		transition: stroke-opacity var(--duration-fast);
		vector-effect: non-scaling-stroke;
	}

	a.row:hover {
		color: var(--color-heading);
	}

	a.row:hover .fill {
		stroke-opacity: 1;
	}
</style>
