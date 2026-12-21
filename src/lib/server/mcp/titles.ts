import type { Film } from '../../catalog/film';
import type { Work, WorkKind } from '../../catalog/library';
import type { WorkSearchResult } from '../../catalog/search';
import type { Series } from '../../catalog/series';
import { loadWorkDetails, saveDetails } from '../library/resolve';
import { foldText } from '../library/search';
import { getTmdbContext } from '../tmdb/index';
import { requestLanguage } from '../tmdb/page';
import { searchWorks, type TmdbContext } from '../tmdb/service';
import { ToolError } from './arguments';

/** Identifier of a title as assistants read and send it, such as `film:78`. */
export function titleId(kind: WorkKind, id: number | string): string {
	return `${kind}:${String(id)}`;
}

/** A stored work as assistants read it. */
export function describeWork(work: Work) {
	return {
		title_id: titleId(work.kind, work.externalId),
		title: work.title,
		year: work.year,
		kind: work.kind
	};
}

const idPattern = /^(film|movie|series|tv|show|serie)\s*[:#/ -]\s*(\d{1,9})$/i;

/** Reads a title identifier, tolerating the other usual words for a film or a series. */
export function parseTitleId(value: string): { kind: WorkKind; id: string } | undefined {
	const match = idPattern.exec(value.trim());
	if (!match) return undefined;
	const word = (match[1] ?? '').toLowerCase();
	return { kind: word === 'film' || word === 'movie' ? 'film' : 'series', id: match[2] ?? '' };
}

export function tmdbContext(): TmdbContext {
	const context = getTmdbContext();
	if (!context) {
		throw new ToolError(
			'This Selfboxd instance has no TMDB key yet, so titles cannot be looked up.',
			'Tell the user to add a TMDB key in Settings, Instance. Do not retry.'
		);
	}
	return context;
}

function lookupFailed(): ToolError {
	return new ToolError(
		'The film database did not answer.',
		'Wait a few seconds and call the tool once more. If it fails again, tell the user.'
	);
}

/** Films and series matching a name, most relevant first. */
export async function searchTitles(
	query: string,
	scope: 'all' | WorkKind
): Promise<WorkSearchResult[]> {
	const result = await searchWorks(tmdbContext(), query, requestLanguage(), 1, scope);
	if (!result.ok) throw lookupFailed();
	return result.value.results.filter((entry): entry is WorkSearchResult => entry.kind !== 'person');
}

export function describeSearchResult(result: WorkSearchResult) {
	return {
		title_id: titleId(result.kind, result.id),
		title: result.title,
		year: result.year,
		kind: result.kind,
		poster_path: result.posterPath,
		...(result.originalTitle && result.originalTitle !== result.title
			? { original_title: result.originalTitle }
			: {}),
		[result.kind === 'film' ? 'directors' : 'creators']: result.people.map((person) => person.name)
	};
}

/** Whether a result bears the name, as its title or else as one of its other titles. */
function named(result: WorkSearchResult, name: string, others: boolean): boolean {
	const wanted = foldText(name).trim();
	const titles = others ? result.alternativeTitles : [result.title, result.originalTitle];
	return titles.some((title) => foldText(title).trim() === wanted);
}

/** Finds the one title a name designates, or explains which titles it could be. */
async function findByName(name: string, year: number | undefined): Promise<WorkSearchResult> {
	const results = await searchTitles(name, 'all');
	if (results.length === 0) {
		throw new ToolError(
			`No film or series is named "${name}".`,
			'Check the spelling, or call search_titles with fewer words.'
		);
	}
	const sameYear = year === undefined ? results : results.filter((entry) => entry.year === year);
	const titled = sameYear.filter((entry) => named(entry, name, false));
	const exact = titled.length > 0 ? titled : sameYear.filter((entry) => named(entry, name, true));
	const candidates = exact.length > 0 ? exact : sameYear;
	const [only] = candidates;
	if (only && (candidates.length === 1 || (exact.length === 0 && results.length === 1))) {
		return only;
	}
	const choices = (candidates.length > 0 ? candidates : results)
		.slice(0, 6)
		.map(
			(entry) =>
				`"${titleId(entry.kind, entry.id)}" = ${entry.title} (${entry.kind}, ${String(entry.year ?? 'year unknown')})`
		)
		.join('; ');
	throw new ToolError(
		`Several titles match "${name}".`,
		`Call the tool again with "title" set to one of these ids: ${choices}. If unsure which one the user means, ask the user.`
	);
}

export interface ResolvedTitle {
	kind: WorkKind;
	details: Film | Series;
}

/** Loads the title an assistant designates by its identifier or by its name. */
export async function resolveTitle(value: string, year?: number): Promise<ResolvedTitle> {
	const context = tmdbContext();
	let target = parseTitleId(value);
	if (!target) {
		const found = await findByName(value, year);
		target = { kind: found.kind, id: String(found.id) };
	}
	const details = await loadWorkDetails(context, target.kind, target.id);
	if (details.ok) return { kind: target.kind, details: details.value };
	if (details.error !== 'not_found') throw lookupFailed();
	throw new ToolError(
		`No ${target.kind} has the id "${titleId(target.kind, target.id)}".`,
		'Call search_titles with the name of the title to get its real id.'
	);
}

/** Stores the title on the instance so that the account can act on it. */
export function storeTitle(title: ResolvedTitle): Work {
	return saveDetails(title.kind, title.details);
}
