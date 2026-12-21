import { describe, expect, it, vi } from 'vitest';
import type { User } from '../auth/users';

vi.mock('$app/server', () => ({ getRequestEvent: () => ({ locals: { user: null } }) }));

const { callTool, handleMessage, protocolVersions } = await import('./protocol');
const { tools } = await import('./tools');

const user = { id: 1, username: 'ada', ratingScale: 'stars' } as User;
const writer = { user, canWrite: true, origin: 'https://films.example' };
const reader = { user, canWrite: false, origin: 'https://films.example' };

async function ask(method: string, params: unknown = {}, caller = writer) {
	const { response } = await handleMessage({ jsonrpc: '2.0', id: 1, method, params }, caller);
	return response;
}

describe('handleMessage', () => {
	it('agrees on the revision the client asks for, or offers the latest', async () => {
		const known = await ask('initialize', { protocolVersion: '2024-11-05' });
		expect(known?.result).toMatchObject({
			protocolVersion: '2024-11-05',
			capabilities: { tools: {} },
			serverInfo: { name: 'selfboxd' }
		});
		const unknown = await ask('initialize', { protocolVersion: '1999-01-01' });
		expect(unknown?.result).toMatchObject({ protocolVersion: protocolVersions[0] });
	});

	it('tells the assistant how to work when it connects', async () => {
		const response = await ask('initialize');
		const { instructions } = response?.result as { instructions: string };
		expect(instructions).toContain('get_account_summary');
		expect(instructions).toContain('log_viewing');
		expect(instructions).toContain('search the web for the poster and nothing else');
	});

	it('answers a ping and stays silent on a notification', async () => {
		expect((await ask('ping'))?.result).toEqual({});
		const notified = await handleMessage(
			{ jsonrpc: '2.0', method: 'notifications/initialized' },
			writer
		);
		expect(notified.response).toBeNull();
	});

	it('refuses what is not a request and what it does not know', async () => {
		expect((await handleMessage('hello', writer)).response?.error?.code).toBe(-32600);
		expect((await handleMessage({ id: 1, method: 'ping' }, writer)).response?.error?.code).toBe(
			-32600
		);
		expect((await ask('sampling/createMessage'))?.error?.code).toBe(-32601);
	});

	it('lists nothing where it has nothing, for clients that ask anyway', async () => {
		expect((await ask('resources/list'))?.result).toEqual({ resources: [] });
		expect((await ask('prompts/list'))?.result).toEqual({ prompts: [] });
	});
});

describe('tools', () => {
	it('describes every tool with a flat schema any model can fill', () => {
		for (const tool of tools) {
			expect(tool.name).toMatch(/^[a-z]+(_[a-z]+)+$/);
			expect(tool.description.length).toBeGreaterThan(40);
			expect(tool.inputSchema.additionalProperties).toBe(false);
			for (const [name, property] of Object.entries(tool.inputSchema.properties)) {
				expect(name).toMatch(/^[a-z0-9_]+$/);
				expect(['string', 'integer', 'boolean', 'array']).toContain(property.type);
				expect(String(property.description).length).toBeGreaterThan(15);
			}
			for (const name of tool.inputSchema.required) {
				expect(tool.inputSchema.properties).toHaveProperty(name);
			}
		}
	});

	it('shows a read-only key only the tools that read', async () => {
		const list = async (caller: typeof writer) => {
			const response = await ask('tools/list', {}, caller);
			return (response?.result as { tools: { name: string }[] }).tools.map((tool) => tool.name);
		};
		expect(await list(writer)).toContain('log_viewing');
		const readable = await list(reader);
		expect(readable).toContain('list_diary');
		expect(readable).not.toContain('log_viewing');
		expect(readable).not.toContain('delete_diary_entry');
		expect(readable).not.toContain('set_title_status');
	});

	it('marks the tools that change or delete', async () => {
		const response = await ask('tools/list');
		const listed = (
			response?.result as {
				tools: { name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[];
			}
		).tools;
		const hints = (name: string) => listed.find((tool) => tool.name === name)?.annotations;
		expect(hints('list_diary')).toMatchObject({ readOnlyHint: true, destructiveHint: false });
		expect(hints('log_viewing')).toMatchObject({ readOnlyHint: false, destructiveHint: false });
		expect(hints('delete_diary_entry')).toMatchObject({ destructiveHint: true });
	});

	it('refuses a read-only key that tries to change something', async () => {
		const { result, changed } = await callTool(reader, 'log_viewing', { title: 'film:78' });
		expect(result.isError).toBe(true);
		expect(result.content[0]?.text).toContain('only read');
		expect(changed).toBe(false);
	});

	it('explains how to recover from a tool or an argument that does not exist', async () => {
		const missing = await callTool(writer, 'log_film', {});
		expect(missing.result.isError).toBe(true);
		expect(missing.result.content[0]?.text).toContain('How to fix: Use one of:');
		expect(missing.result.content[0]?.text).toContain('log_viewing');

		const misnamed = await callTool(writer, 'log_viewing', { title: 'film:78', rating: 9 });
		expect(misnamed.result.isError).toBe(true);
		expect(misnamed.result.content[0]?.text).toContain('no argument named "rating"');
		expect(misnamed.result.content[0]?.text).toContain('rating_out_of_10');
	});

	it('refuses arguments that are not an object', async () => {
		const outcome = await callTool(writer, 'list_diary', [1, 2]);
		expect(outcome.result.isError).toBe(true);
	});
});
