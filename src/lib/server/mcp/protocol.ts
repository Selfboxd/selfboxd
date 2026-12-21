import manifest from '../../../../package.json' with { type: 'json' };
import type { User } from '../auth/users';
import { ToolError, type ToolArguments } from './arguments';
import { imageKey } from '../../catalog/images';
import { getDatabase } from '../db/index';
import { listImageChoices } from '../library/images';
import { findWork } from '../library/works';
import { posterUrl, withLinks } from './query';
import { tools, toolsFor } from './tools';

/** Revisions of the protocol this server speaks, the preferred one first. */
export const protocolVersions = ['2025-06-18', '2025-03-26', '2024-11-05'];

export interface McpCaller {
	user: User;
	canWrite: boolean;
	/** Origin of the instance as the assistant reaches it, for the links of its pages. */
	origin: string;
}

interface JsonRpcResponse {
	jsonrpc: '2.0';
	id: string | number | null;
	result?: unknown;
	error?: { code: number; message: string };
}

const instructions = [
	'Selfboxd is the personal film and series diary of one user. These tools read and change that diary.',
	'How to work:',
	'1. Call get_account_summary first to learn the date of today and how ratings work.',
	'2. A title is designated by "title": its id such as "film:78" (from search_titles), or its exact name.',
	'3. Ratings are whole numbers from 1 to 10. Double a rating given in stars: 4 stars = 8. Each rating comes with "rating_in_words": repeat those words exactly when you tell the user a rating.',
	'4. Dates are written YYYY-MM-DD.',
	'5. Every title and list in an answer comes with "link", the address of its page on Selfboxd, and every title with "poster", the URL of its poster. Each time you mention or recommend a title, give its link to the user, as a Markdown link on its name. For a title you thought of yourself, call search_titles to get its link and poster.',
	'6. Present each title on its own, written once: one card per title if your interface has cards or rows with a picture, otherwise one item of a numbered list. Each one gives the title as a Markdown link on its name, its year and its director, then one or two sentences. For its picture, use "poster" only if your interface displays pictures from any address. Some interfaces, such as Le Chat, display only pictures whose address came from their own web search and show an empty box for "poster": there, never put "poster" in a picture, and search the web for the poster and nothing else, one title per search: search the exact original title, the year, the director and the word poster, and take a picture only from a result about that same film, with the same title and year, preferably from themoviedb.org. If you are not sure, show no picture.',
	'7. For any information about a film or a series (synopsis, cast, director, year), use search_titles and get_title rather than your own memory.',
	'8. When the user says they watched something, call log_viewing. Only send what the user told you; never invent a rating or a review.',
	'9. For "the last things I watched" or "what did I watch in a period" use list_diary: it starts with the latest viewing. For "what have I seen or liked" use list_watched. Both filter by studio (such as "Marvel"), words of the title, genre, director, actor, release year and rating.',
	'10. search_titles searches every film and series that exists, watched or not. To know what the user watched, use list_watched, list_diary or check_watched.',
	'11. Before recommending a title, call get_statistics to learn the taste of the user (add "genre", "director" or "actor" to study one part), then call check_watched with your candidates and only recommend those not watched yet.',
	'12. Change something only when the user asked for it: log_viewing, update_diary_entry, delete_diary_entry, set_title_status, the list tools (create_list, update_list, add_to_list, remove_from_list, delete_list) and set_favourite. Never delete without a clear request.',
	'13. Lists answer with "has_more" and "next_offset": call the same tool again with "offset" set to "next_offset" to read on.',
	'14. When a tool answers with an error, read its "How to fix" line and follow it.'
].join('\n');

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: string, isError = false) {
	return { content: [{ type: 'text', text: value }], isError };
}

function describeTools(canWrite: boolean) {
	return toolsFor(canWrite).map((tool) => ({
		name: tool.name,
		title: tool.title,
		description: tool.description,
		inputSchema: tool.inputSchema,
		annotations: {
			title: tool.title,
			readOnlyHint: !tool.writes,
			destructiveHint: tool.destructive ?? false,
			openWorldHint: false
		}
	}));
}

/** Arguments of a call, also accepted as JSON text, which some models send. */
function readArguments(value: unknown): ToolArguments | undefined {
	if (value === undefined || value === null) return {};
	if (isObject(value)) return value;
	if (typeof value !== 'string') return undefined;
	try {
		const parsed: unknown = JSON.parse(value);
		return isObject(parsed) ? parsed : undefined;
	} catch {
		return undefined;
	}
}

export interface ToolCallOutcome {
	result: ReturnType<typeof text>;
	/** Whether the call changed the library. */
	changed: boolean;
}

/** Runs a tool and turns its answer, or its refusal, into text an assistant can act on. */
export async function callTool(
	caller: McpCaller,
	name: unknown,
	rawArguments: unknown
): Promise<ToolCallOutcome> {
	const failure = (message: string, fix: string): ToolCallOutcome => ({
		result: text(`Error: ${message}\nHow to fix: ${fix}`, true),
		changed: false
	});
	const tool = tools.find((entry) => entry.name === name);
	if (!tool) {
		const names = toolsFor(caller.canWrite)
			.map((entry) => entry.name)
			.join(', ');
		return failure(`There is no tool named "${String(name)}".`, `Use one of: ${names}.`);
	}
	if (tool.writes && !caller.canWrite) {
		return failure(
			'This connection may only read the account, not change it.',
			'Tell the user to create a key that allows changes in Settings, AI assistants. Do not retry.'
		);
	}
	const args = readArguments(rawArguments);
	if (!args)
		return failure('The arguments are not a JSON object.', 'Send the arguments as a JSON object.');
	const unknown = Object.keys(args).filter((key) => !(key in tool.inputSchema.properties));
	if (unknown.length > 0) {
		const known = Object.keys(tool.inputSchema.properties).join(', ') || 'none';
		return failure(
			`${tool.name} has no argument named ${unknown.map((key) => `"${key}"`).join(', ')}.`,
			`Use only these arguments: ${known}.`
		);
	}
	try {
		const db = getDatabase();
		const chosen = listImageChoices(db, caller.user.id);
		const answer = withLinks(await tool.run(args, caller.user), {
			title: (kind, id) => `${caller.origin}/${kind}/${id}`,
			poster: (kind, id, given) =>
				[chosen[imageKey(kind, id)]?.poster, findWork(db, kind, id)?.posterPath, given].find(
					(path) => posterUrl(path) !== null
				) ?? null,
			list: (id) => `${caller.origin}/lists/${String(id)}`,
			search: (name) => `${caller.origin}/search?q=${encodeURIComponent(name)}`
		});
		return { result: text(JSON.stringify(answer, null, 1)), changed: tool.writes };
	} catch (error) {
		if (error instanceof ToolError) return failure(error.message, error.fix);
		console.error(`MCP tool ${tool.name} failed`, error);
		return failure(
			'Selfboxd could not complete this action.',
			'Try once more. If it fails again, tell the user.'
		);
	}
}

export interface McpReply {
	/** Answer to send back, or `null` for a notification, which gets none. */
	response: JsonRpcResponse | null;
	changed: boolean;
}

/** Answers one JSON-RPC message of the Model Context Protocol. */
export async function handleMessage(message: unknown, caller: McpCaller): Promise<McpReply> {
	const failed = (id: JsonRpcResponse['id'], code: number, text: string): McpReply => ({
		response: { jsonrpc: '2.0', id, error: { code, message: text } },
		changed: false
	});
	if (!isObject(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
		return failed(null, -32600, 'Invalid request');
	}
	const { id, method } = message;
	if (id === undefined || id === null) return { response: null, changed: false };
	if (typeof id !== 'string' && typeof id !== 'number')
		return failed(null, -32600, 'Invalid request');
	const done = (result: unknown, changed = false): McpReply => ({
		response: { jsonrpc: '2.0', id, result },
		changed
	});
	const params = isObject(message.params) ? message.params : {};

	switch (method) {
		case 'initialize': {
			const wanted = params.protocolVersion;
			return done({
				protocolVersion:
					protocolVersions.find((version) => version === wanted) ?? protocolVersions[0],
				capabilities: { tools: { listChanged: false } },
				serverInfo: { name: 'selfboxd', title: 'Selfboxd', version: manifest.version },
				instructions
			});
		}
		case 'ping':
			return done({});
		case 'tools/list':
			return done({ tools: describeTools(caller.canWrite) });
		case 'tools/call': {
			const outcome = await callTool(caller, params.name, params.arguments);
			return done(outcome.result, outcome.changed);
		}
		case 'resources/list':
			return done({ resources: [] });
		case 'resources/templates/list':
			return done({ resourceTemplates: [] });
		case 'prompts/list':
			return done({ prompts: [] });
		default:
			return failed(id, -32601, `Method not found: ${method}`);
	}
}
