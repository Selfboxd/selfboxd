import type { DiaryEntry, SeriesStatus, WorkKind } from '#lib/catalog/library.js';

/** The film or series a new viewing is logged for. */
export interface LogFilm {
	/** Identifier of the film or series at TMDB. */
	id: string;
	kind: WorkKind;
	title: string;
	year: number | null;
	posterPath: string | null;
}

/** What the log dialog starts from when it logs a new viewing. */
export interface LogDefaults {
	rating: number | null;
	liked: boolean;
	rewatch: boolean;
	/** Season chosen first when a series is logged. */
	season?: number | null;
}

/** A season a series can be logged for. */
export interface LogSeason {
	number: number;
	name: string;
}

/** What the log dialog works on: a new viewing or an existing entry. */
export type LogTarget = (
	{ kind: 'new'; film: LogFilm; defaults: LogDefaults } | { kind: 'edit'; entry: DiaryEntry }
) & {
	/** Seasons offered when the work is a series. */
	seasons?: LogSeason[];
	/** Status of the series chosen first; finished when it has none yet. */
	status?: SeriesStatus | null;
};

/** A season shown as a poster, logged as part of its series. */
export interface PosterSeason {
	number: number;
	/** Title of the series. */
	title: string;
	/** Every season of the series, offered by the log dialog. */
	seasons: LogSeason[];
	/** Whether the season has a diary entry of its own. */
	logged: boolean;
	/** Rating of the latest entry about the season. */
	rating: number | null;
	/** Whether the latest entry about the season is liked. */
	liked: boolean;
}
