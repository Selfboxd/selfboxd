import { favouriteSlots, type WorkList } from '../../catalog/library';
import { getDatabase } from '../db/index';
import {
	appendToList,
	createList,
	deleteList,
	getList,
	removeListItem,
	setListItemNote,
	updateList
} from '../library/lists';
import { clearFavourite, listFavourites, setFavourite } from '../library/profile';
import {
	flagArgument,
	integerArgument,
	requiredText,
	textArgument,
	ToolError,
	type ToolArguments
} from './arguments';
import { titlesNamed } from './query';
import { schema, titleProperty, yearProperty, type Tool } from './schema';
import { describeWork, parseTitleId, resolveTitle, storeTitle, titleId } from './titles';

/** Longest name of a list. */
const nameMax = 100;
/** Longest description of a list. */
const descriptionMax = 5_000;
/** Longest note of a title in a list. */
const noteMax = 1_000;

/** The list of an account an assistant designates by its "list_id". */
export function listOf(userId: number, args: ToolArguments): WorkList {
	const id = integerArgument(args, 'list_id', { min: 1, max: Number.MAX_SAFE_INTEGER });
	const list = id === undefined ? undefined : getList(getDatabase(), userId, id);
	if (!list) {
		throw new ToolError(
			id === undefined ? '"list_id" is missing.' : `No list has the id ${String(id)}.`,
			'Call list_lists to find the "list_id" of the list.'
		);
	}
	return list;
}

function boundedText(args: ToolArguments, name: string, max: number): string | undefined {
	const value = textArgument(args, name);
	if (value !== undefined && value.length > max) {
		throw new ToolError(
			`"${name}" is too long.`,
			`Shorten "${name}" to ${String(max)} characters.`
		);
	}
	return value;
}

function summary(list: WorkList) {
	return {
		list_id: list.id,
		name: list.name,
		description: list.description,
		ranked: list.ranked,
		titles: list.items.length
	};
}

const listIdProperty = {
	type: 'integer',
	description: 'Id of the list, such as 3. Get it from list_lists.'
};
const listNameProperty = {
	type: 'string',
	description: 'Name of the list, such as "Best of 2026".'
};
const descriptionProperty = {
	type: 'string',
	description: 'What the list is about, in a few sentences. Leave it out when there is none.'
};
const rankedProperty = {
	type: 'boolean',
	description: 'true when the order matters, as in a ranking from best to worst. Default false.'
};

/** Tools that change the lists and the favourites of an account. */
export const listTools: Tool[] = [
	{
		name: 'create_list',
		title: 'Create a list',
		description:
			'Creates a custom list, empty or with titles. Only call it when the user asked for a new list. Answers its "list_id"; add more titles later with add_to_list.',
		inputSchema: schema(
			{
				name: listNameProperty,
				description: descriptionProperty,
				ranked: rankedProperty,
				titles: {
					type: 'array',
					items: { type: 'string' },
					description:
						'Titles to put in the list, in order, such as ["film:78", "Arrival"]. Ids from search_titles are best. At most 20; leave it out for an empty list.'
				}
			},
			['name']
		),
		writes: true,
		run: async (args, user) => {
			const name = boundedText(args, 'name', nameMax);
			if (name === undefined) {
				throw new ToolError('"name" is missing.', 'Call the tool again with "name".');
			}
			const wanted = Array.isArray(args.titles)
				? args.titles.filter(
						(item): item is string => typeof item === 'string' && item.trim() !== ''
					)
				: [];
			if (wanted.length > 20) {
				throw new ToolError(
					'"titles" holds more than 20 titles.',
					'Send at most 20 titles, then add the others with add_to_list.'
				);
			}
			const works = [];
			for (const value of wanted) works.push(storeTitle(await resolveTitle(value)));
			const db = getDatabase();
			const id = createList(db, user.id, {
				name,
				description: boundedText(args, 'description', descriptionMax) ?? '',
				ranked: flagArgument(args, 'ranked') ?? false
			});
			appendToList(
				db,
				user.id,
				id,
				works.map((work) => work.id)
			);
			const list = getList(db, user.id, id);
			return { done: `Created the list "${name}".`, ...(list ? summary(list) : { list_id: id }) };
		}
	},
	{
		name: 'update_list',
		title: 'Rename or describe a list',
		description:
			'Changes the name, the description or the ranking of a list. Send "list_id" and only what changes.',
		inputSchema: schema(
			{
				list_id: listIdProperty,
				name: listNameProperty,
				description: {
					...descriptionProperty,
					description: 'New description. Send "" to remove it.'
				},
				ranked: rankedProperty
			},
			['list_id']
		),
		writes: true,
		run: (args, user) => {
			const list = listOf(user.id, args);
			const description =
				args.description === '' ? '' : boundedText(args, 'description', descriptionMax);
			const db = getDatabase();
			updateList(db, user.id, list.id, {
				name: boundedText(args, 'name', nameMax) ?? list.name,
				description: description ?? list.description,
				ranked: flagArgument(args, 'ranked') ?? list.ranked
			});
			const updated = getList(db, user.id, list.id) ?? list;
			return { done: `Changed the list "${updated.name}".`, ...summary(updated) };
		}
	},
	{
		name: 'add_to_list',
		title: 'Add a title to a list',
		description:
			'Adds a film or series at the end of a list, with an optional note. When the title is already in the list, only its note changes.',
		inputSchema: schema(
			{
				list_id: listIdProperty,
				title: titleProperty,
				year: yearProperty,
				note: {
					type: 'string',
					description: 'Short note about the title in this list. Leave it out when there is none.'
				}
			},
			['list_id', 'title']
		),
		writes: true,
		run: async (args, user) => {
			const list = listOf(user.id, args);
			const work = storeTitle(
				await resolveTitle(
					requiredText(args, 'title'),
					integerArgument(args, 'year', { min: 1800, max: 2200 })
				)
			);
			const note = boundedText(args, 'note', noteMax);
			const db = getDatabase();
			const already = list.items.some((item) => item.work.id === work.id);
			appendToList(db, user.id, list.id, [work.id]);
			if (note !== undefined) setListItemNote(db, user.id, list.id, work.id, note);
			return {
				done: already
					? `"${work.title}" was already in "${list.name}".`
					: `Added "${work.title}" to "${list.name}".`,
				...describeWork(work),
				list: summary(getList(db, user.id, list.id) ?? list)
			};
		}
	},
	{
		name: 'remove_from_list',
		title: 'Remove a title from a list',
		description:
			'Takes a film or series out of a list. Only call it when the user asked for it. The title stays in the library.',
		inputSchema: schema(
			{
				list_id: listIdProperty,
				title: {
					...titleProperty,
					description:
						'The title to remove: its id such as "film:78", or its name as get_list shows it.'
				}
			},
			['list_id', 'title']
		),
		writes: true,
		destructive: true,
		run: (args, user) => {
			const list = listOf(user.id, args);
			const value = requiredText(args, 'title');
			const id = parseTitleId(value);
			const rows = list.items.map((item) => ({
				work: item.work,
				title: item.work.title,
				year: item.work.year
			}));
			const found = id
				? rows.filter(
						(row) => titleId(row.work.kind, row.work.externalId) === titleId(id.kind, id.id)
					)
				: titlesNamed(rows, value);
			const target = found[0];
			if (!target || found.length > 1) {
				throw new ToolError(
					found.length > 1
						? `Several titles of "${list.name}" match "${value}".`
						: `"${list.name}" holds no title "${value}".`,
					'Call get_list and send the "title_id" of the title to remove.'
				);
			}
			removeListItem(getDatabase(), user.id, list.id, target.work.id);
			return { done: `Removed "${target.title}" from "${list.name}".` };
		}
	},
	{
		name: 'delete_list',
		title: 'Delete a list',
		description:
			'Deletes a whole list for good. Only call it when the user clearly asked to delete that list. The titles stay in the library.',
		inputSchema: schema({ list_id: listIdProperty }, ['list_id']),
		writes: true,
		destructive: true,
		run: (args, user) => {
			const list = listOf(user.id, args);
			deleteList(getDatabase(), user.id, list.id);
			return { done: `Deleted the list "${list.name}".` };
		}
	},
	{
		name: 'set_favourite',
		title: 'Choose a favourite',
		description: `Puts a film or series in one of the ${String(favouriteSlots)} favourite places shown on the profile, or empties a place. Send "slot" and "title"; send "slot" alone to empty it.`,
		inputSchema: schema(
			{
				slot: {
					type: 'integer',
					minimum: 1,
					maximum: favouriteSlots,
					description: `Place from 1 (first) to ${String(favouriteSlots)}.`
				},
				title: {
					...titleProperty,
					description: `${titleProperty.description} Leave it out to empty the place.`
				},
				year: yearProperty
			},
			['slot']
		),
		writes: true,
		run: async (args, user) => {
			const slot = integerArgument(args, 'slot', { min: 1, max: favouriteSlots });
			if (slot === undefined) {
				throw new ToolError(
					'"slot" is missing.',
					`Send "slot" from 1 to ${String(favouriteSlots)}.`
				);
			}
			const value = textArgument(args, 'title');
			const db = getDatabase();
			if (value === undefined) {
				clearFavourite(db, user.id, slot);
			} else {
				const work = storeTitle(
					await resolveTitle(value, integerArgument(args, 'year', { min: 1800, max: 2200 }))
				);
				setFavourite(db, user.id, slot, work.id);
			}
			return {
				done:
					value === undefined ? `Emptied favourite place ${String(slot)}.` : 'Favourites changed.',
				favourites: listFavourites(db, user.id).map((work, index) => ({
					slot: index + 1,
					...(work ? describeWork(work) : { title: null })
				}))
			};
		}
	}
];
