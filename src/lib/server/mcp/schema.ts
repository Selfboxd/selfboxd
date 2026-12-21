import { ratingMax, ratingMin } from '../../catalog/library';
import type { User } from '../auth/users';
import { integerArgument, type ToolArguments } from './arguments';

/** JSON Schema of the arguments of a tool, kept flat so that every model can fill it. */
export interface InputSchema {
	type: 'object';
	properties: Record<string, Record<string, unknown>>;
	required: string[];
	additionalProperties: false;
}

export interface Tool {
	name: string;
	/** Short name shown to people. */
	title: string;
	description: string;
	inputSchema: InputSchema;
	/** Whether the tool changes the library. */
	writes: boolean;
	/** Whether the tool removes something the account wrote. */
	destructive?: boolean;
	run: (args: ToolArguments, user: User) => unknown;
}

export const pageSizeDefault = 20;
export const pageSizeMax = 50;

export function schema(
	properties: InputSchema['properties'],
	required: string[] = []
): InputSchema {
	return { type: 'object', properties, required, additionalProperties: false };
}

export const titleProperty = {
	type: 'string',
	description:
		'The film or series. Best: its id from search_titles, such as "film:78" or "series:1400". Also accepted: its exact name, such as "Blade Runner".'
};
export const yearProperty = {
	type: 'integer',
	description:
		'Release year of the title, such as 1982. Only useful when "title" is a name shared by several titles.'
};
export const ratingProperty = {
	type: 'integer',
	minimum: ratingMin,
	maximum: ratingMax,
	description:
		'Rating as a whole number from 1 (worst) to 10 (best). Convert stars by doubling: 5 stars = 10, 4.5 stars = 9, 4 stars = 8, 3 stars = 6, half a star = 1.'
};
export const limitProperty = {
	type: 'integer',
	minimum: 1,
	maximum: pageSizeMax,
	description: `How many results to return, from 1 to ${String(pageSizeMax)}. Default ${String(pageSizeDefault)}.`
};
export const offsetProperty = {
	type: 'integer',
	minimum: 0,
	description:
		'How many results to skip. Default 0. To read the next page, send the "next_offset" of the previous answer.'
};

/** Cuts a list into the page an assistant asked for, telling it how to read on. */
export function page<Item>(items: Item[], args: ToolArguments, key: string) {
	const limit = integerArgument(args, 'limit', { min: 1, max: pageSizeMax }) ?? pageSizeDefault;
	const offset = integerArgument(args, 'offset', { min: 0, max: 1_000_000 }) ?? 0;
	const shown = items.slice(offset, offset + limit);
	const hasMore = offset + shown.length < items.length;
	return {
		total: items.length,
		returned: shown.length,
		has_more: hasMore,
		next_offset: hasMore ? offset + shown.length : null,
		[key]: shown
	};
}
