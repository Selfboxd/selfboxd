<script lang="ts">
	import CommunityRatings from '#lib/components/community/CommunityRatings.svelte';
	import CommunityReviews from '#lib/components/community/CommunityReviews.svelte';
	import TmdbReviews from '#lib/components/community/TmdbReviews.svelte';
	import {
		loadCommunity,
		type CommunityState
	} from '#lib/components/community/community.svelte.js';
	import { resolve } from '$app/paths';
	import type { DiaryEntry } from '#lib/catalog/library.js';
	import Backdrop from '#lib/components/Backdrop.svelte';
	import { sharedDialogs } from '#lib/components/library/shared-dialogs.svelte.js';
	import { imageKey } from '#lib/catalog/images.js';
	import FilmActions from '#lib/components/film/FilmActions.svelte';
	import FilmDetails from '#lib/components/film/FilmDetails.svelte';
	import FilmPoster from '#lib/components/film/FilmPoster.svelte';
	import FilmWatch from '#lib/components/film/FilmWatch.svelte';
	import FormError from '#lib/components/FormError.svelte';
	import EntrySummary from '#lib/components/library/EntrySummary.svelte';
	import LogDialog from '#lib/components/library/LogDialog.svelte';
	import type { LogTarget } from '#lib/components/library/log-target.js';
	import ListsDialog from '#lib/components/library/ListsDialog.svelte';
	import WatchlistDialog from '#lib/components/library/WatchlistDialog.svelte';
	import TmdbSetupNotice from '#lib/components/TmdbSetupNotice.svelte';
	import { errorMessage } from '#lib/i18n/errors.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let logTarget = $state<LogTarget | null>(null);
	let watchlistOpen = $state(false);
	let listsOpen = $state(false);

	const scale = $derived(data.user?.ratingScale ?? 'stars');

	let community = $state<CommunityState>({ status: 'loading' });
	$effect(() => {
		if (data.state !== 'ready' || !data.letterboxd) return;
		const address = `/api/v1/films/${String(data.film.id)}/letterboxd`;
		let current = true;
		community = { status: 'loading' };
		void loadCommunity(address).then((loaded) => {
			if (current) community = loaded;
		});
		return () => {
			current = false;
		};
	});
	const watchlistError = $derived(
		form?.action === 'watchlist' && 'error' in form ? form.error : undefined
	);

	function formatCount(count: number): string {
		return new Intl.NumberFormat(getLocale()).format(count);
	}
</script>

<svelte:head>
	<title>{data.state === 'ready' ? data.film.title : m.nav_search()} - Selfboxd</title>
</svelte:head>

{#if data.state === 'not_configured'}
	<TmdbSetupNotice isAdmin={data.user?.isAdmin ?? false} />
{:else if data.state === 'error'}
	<FormError message={errorMessage(data.error)} />
{:else}
	{@const film = data.film}
	{@const backdropPath = data.images[imageKey('film', film.id)]?.backdrop ?? film.backdropPath}
	{#if backdropPath}
		<Backdrop path={backdropPath} />
	{/if}

	<div class="film" class:with-backdrop={backdropPath}>
		<aside class="side">
			<FilmPoster {film} size="large" linked={false} actions />
			<FilmWatch watch={film.watch} trailerKey={film.trailerKey} />
		</aside>

		<div class="main">
			<header>
				<h1>{film.title}</h1>
				<p class="byline">
					{#if film.year}<span class="year">{film.year}</span>{/if}
					{#if film.directors.length > 0}
						<span class="directed">
							{m.film_directed_by()}
							<span class="directors">
								{#each film.directors as person, index (person.id)}{#if index > 0}<span class="sep">
											,
										</span>{/if}<a href={resolve('/(app)/person/[id]', { id: String(person.id) })}>
										{person.name}
									</a>{/each}
							</span>
						</span>
					{/if}
				</p>
				{#if film.originalTitle !== film.title}
					<p class="original">{film.originalTitle}</p>
				{/if}
			</header>

			<div class="columns">
				<div class="text">
					{#if film.tagline}<p class="tagline">{film.tagline}</p>{/if}
					{#if film.overview}<p class="overview">{film.overview}</p>{/if}

					<FilmDetails {film} />

					<p class="footer">
						{#if film.runtime}<span>{m.film_runtime({ minutes: film.runtime })}</span>{/if}
						<span class="more-at">
							{m.film_more_at()}
							<a
								class="micro"
								href="https://www.themoviedb.org/movie/{film.id}"
								target="_blank"
								rel="noopener noreferrer"
							>
								TMDB
							</a>
						</span>
					</p>
				</div>

				<div class="sidebar">
					{#if form?.action === 'watch' && 'error' in form}
						<FormError message={errorMessage(form.error)} />
					{/if}
					<FilmActions
						onimages={(mode: 'poster' | 'backdrop') => {
							sharedDialogs.images = { filmId: String(film.id), kind: 'film', mode };
						}}
						state={data.library.state}
						{scale}
						onlog={() =>
							(logTarget = {
								kind: 'new',
								film: {
									id: String(film.id),
									kind: 'film',
									title: film.title,
									year: film.year,
									posterPath: film.posterPath
								},
								defaults: {
									rating: data.library.state.rating,
									liked: data.library.state.liked,
									rewatch: data.library.state.watched
								}
							})}
						onedit={() => {
							const [entry] = data.library.entries;
							if (entry) logTarget = { kind: 'edit', entry };
						}}
						onwatchlist={() => (watchlistOpen = true)}
						onlists={() => (listsOpen = true)}
					/>

					<section class="ratings">
						<header class="ratings-header">
							<h2>{m.film_ratings()}</h2>
							{#if film.rating.count > 0}
								<span>{m.film_rating_count({ count: formatCount(film.rating.count) })}</span>
							{/if}
						</header>
						{#if film.rating.count > 0}
							<p class="average">{film.rating.average.toFixed(1)}<span>/10</span></p>
						{/if}
					</section>
					{#if data.letterboxd}<CommunityRatings {community} {scale} />{/if}
				</div>
			</div>

			{#if data.letterboxd}<CommunityReviews {community} {scale} />{/if}
			<TmdbReviews address="/api/v1/films/{film.id}/reviews" {scale} />

			{#if data.library.entries.length > 0}
				<section class="activity" id="activity">
					<h2 class="section-title">{m.activity_title()}</h2>
					{#each data.library.entries as entry (entry.id)}
						<EntrySummary
							{entry}
							{scale}
							onedit={(selected: DiaryEntry) => (logTarget = { kind: 'edit', entry: selected })}
						/>
					{/each}
				</section>
			{/if}

			{#if data.related && data.related.films.length > 0}
				<section class="related" aria-label={data.related.name}>
					<h2 class="section-title">{m.film_related()}</h2>
					<ul>
						{#each data.related.films as other (other.id)}
							<li><FilmPoster film={other} size="medium" /></li>
						{/each}
					</ul>
				</section>
			{/if}
		</div>
	</div>

	<LogDialog bind:target={logTarget} {scale} />
	<ListsDialog
		bind:open={listsOpen}
		filmId={String(film.id)}
		lists={data.library.lists}
		member={data.library.listMembership}
	/>
	<WatchlistDialog
		bind:open={watchlistOpen}
		current={data.library.watchlist}
		error={watchlistError}
	/>
{/if}

<style>
	.film {
		display: grid;
		grid-template-columns: var(--poster-large) minmax(0, 1fr);
		gap: var(--space-12);
		align-items: start;
	}

	.with-backdrop {
		margin-top: var(--backdrop-offset);
	}

	.side {
		position: sticky;
		top: var(--space-4);
		display: flex;
		flex-direction: column;
		gap: var(--space-6);
	}

	h1 {
		display: inline;
		margin-inline-end: var(--space-2);
		font-family: var(--font-display);
		font-size: var(--font-size-film-title);
		font-weight: 900;
		line-height: 1.1;
		letter-spacing: -0.01em;
	}

	.byline {
		display: inline;
		color: var(--color-text);
		font-size: var(--font-size-large);
		font-weight: 300;
	}

	.year {
		margin-inline-end: var(--space-2);
		color: var(--color-text-strong);
	}

	.directed {
		display: inline-block;
	}

	.directors {
		color: var(--color-text-strong);
	}

	.sep {
		margin-inline-end: 0.25em;
	}

	.byline a {
		color: inherit;
	}

	.byline a:hover {
		color: var(--color-heading);
	}

	.original {
		margin-top: var(--space-1);
		color: var(--color-text);
		font-style: italic;
	}

	.columns {
		display: grid;
		grid-template-columns: minmax(0, 1fr) var(--sidebar-width);
		gap: var(--space-12);
		margin-top: var(--space-8);
	}

	.tagline {
		margin-bottom: var(--space-3);
		font-size: var(--font-size-control);
		letter-spacing: var(--letter-spacing-caps);
		text-transform: uppercase;
	}

	.overview {
		margin-bottom: var(--space-8);
		font-family: var(--font-heading);
		font-size: var(--font-size-prose);
		line-height: 1.55;
	}

	.footer {
		display: flex;
		gap: var(--space-4);
		align-items: center;
		margin-top: var(--space-6);
		font-size: var(--font-size-small);
	}

	.more-at {
		display: flex;
		gap: var(--space-2);
		align-items: center;
	}

	.micro {
		padding: 0 var(--space-1);
		border: 2px solid var(--color-micro-border);
		border-radius: var(--radius-small);
		color: var(--color-text);
		font-size: var(--font-size-micro);
		letter-spacing: var(--letter-spacing-caps);
	}

	.micro:hover {
		border-color: var(--color-text);
		color: var(--color-heading);
	}

	.ratings-header {
		display: flex;
		gap: var(--space-2);
		align-items: baseline;
		justify-content: space-between;
		margin-bottom: var(--space-3);
		padding-bottom: var(--space-1);
		border-bottom: 1px solid var(--color-border);
		font-size: var(--font-size-small);
	}

	.ratings-header h2 {
		color: var(--color-text);
		font-family: var(--font-body);
		font-size: var(--font-size-control);
		letter-spacing: var(--letter-spacing-caps);
		text-transform: uppercase;
	}

	.average {
		color: var(--color-text);
		font-size: var(--font-size-title);
		font-weight: 300;
		text-align: end;
	}

	.average span {
		font-size: var(--font-size-body);
	}

	.sidebar {
		display: flex;
		flex-direction: column;
		gap: var(--space-6);
	}

	.activity,
	.related {
		margin-top: var(--space-12);
	}

	.related ul {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	@media (max-width: 48rem) {
		.film,
		.columns {
			grid-template-columns: minmax(0, 1fr);
		}

		.side {
			position: static;
			max-width: var(--poster-large);
		}
	}
</style>
