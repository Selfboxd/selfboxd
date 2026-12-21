import { apiError, apiJson } from '#lib/server/api/responses.js';
import { getDatabase } from '#lib/server/db/index.js';
import { findAssistantKey } from '#lib/server/mcp/keys.js';
import { handleMessage, type McpCaller } from '#lib/server/mcp/protocol.js';
import { profileChanged } from '#lib/server/public/sync.js';
import type { RequestHandler } from './$types';

const bearerPrefix = 'bearer ';
/** Most messages one request may carry. */
const batchLimit = 20;

const unauthorized = () =>
	apiError(401, 'unauthenticated', {}, { 'WWW-Authenticate': 'Bearer realm="Selfboxd MCP"' });

const methodNotAllowed: RequestHandler = () =>
	apiError(405, 'method_not_allowed', {}, { Allow: 'POST' });

export const GET = methodNotAllowed;
export const DELETE = methodNotAllowed;

export const POST: RequestHandler = async ({ request, url }) => {
	const authorization = request.headers.get('authorization') ?? '';
	if (!authorization.toLowerCase().startsWith(bearerPrefix)) return unauthorized();
	const access = findAssistantKey(getDatabase(), authorization.slice(bearerPrefix.length).trim());
	if (!access) return unauthorized();
	const caller: McpCaller = {
		user: access.user,
		canWrite: access.key.canWrite,
		origin: url.origin
	};

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return apiJson(
			{ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
			400
		);
	}
	const messages = Array.isArray(body) ? body : [body];
	if (messages.length === 0 || messages.length > batchLimit) {
		return apiJson(
			{ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } },
			400
		);
	}

	const replies = [];
	for (const message of messages) replies.push(await handleMessage(message, caller));
	if (replies.some((reply) => reply.changed)) profileChanged(access.user.id);

	const responses = replies.flatMap((reply) => (reply.response ? [reply.response] : []));
	if (responses.length === 0) return new Response(null, { status: 202 });
	return apiJson(Array.isArray(body) ? responses : responses[0]);
};
