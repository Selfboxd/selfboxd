/** A refusal the assistant can recover from: what went wrong, then what to do instead. */
export class ToolError extends Error {
	constructor(
		message: string,
		readonly fix: string
	) {
		super(message);
	}
}

export type ToolArguments = Record<string, unknown>;

function given(args: ToolArguments, name: string): unknown {
	const value = args[name];
	return value === null || value === '' ? undefined : value;
}

/** A text argument, trimmed; numbers are accepted and written out. */
export function textArgument(args: ToolArguments, name: string): string | undefined {
	const value = given(args, name);
	if (value === undefined) return undefined;
	if (typeof value === 'string') return value.trim() || undefined;
	if (typeof value === 'number' && Number.isFinite(value)) return String(value);
	throw new ToolError(`"${name}" must be text.`, `Send "${name}" as a string.`);
}

export function requiredText(args: ToolArguments, name: string): string {
	const value = textArgument(args, name);
	if (value === undefined) {
		throw new ToolError(`"${name}" is missing.`, `Call the tool again with "${name}".`);
	}
	return value;
}

/** A whole number argument within a range; digits sent as text are accepted. */
export function integerArgument(
	args: ToolArguments,
	name: string,
	range: { min: number; max: number }
): number | undefined {
	const value = given(args, name);
	if (value === undefined) return undefined;
	const number =
		typeof value === 'number'
			? value
			: typeof value === 'string' && /^-?\d+$/.test(value.trim())
				? Number(value.trim())
				: Number.NaN;
	if (!Number.isInteger(number) || number < range.min || number > range.max) {
		throw new ToolError(
			`"${name}" must be a whole number from ${String(range.min)} to ${String(range.max)}.`,
			`Send "${name}" as a number such as ${String(range.min)}, with no decimals.`
		);
	}
	return number;
}

const truthy = new Set(['true', 'yes', '1']);
const falsy = new Set(['false', 'no', '0']);

/** A yes or no argument; `"true"`, `"yes"`, `1` and their opposites are accepted. */
export function flagArgument(args: ToolArguments, name: string): boolean | undefined {
	const value = given(args, name);
	if (value === undefined) return undefined;
	if (typeof value === 'boolean') return value;
	const text = typeof value === 'number' ? String(value) : value;
	if (typeof text === 'string') {
		const lowered = text.trim().toLowerCase();
		if (truthy.has(lowered)) return true;
		if (falsy.has(lowered)) return false;
	}
	throw new ToolError(`"${name}" must be true or false.`, `Send "${name}" as true or false.`);
}

/** One of a few fixed words, whatever its case. */
export function choiceArgument<const Choice extends string>(
	args: ToolArguments,
	name: string,
	choices: readonly Choice[]
): Choice | undefined {
	const value = textArgument(args, name)?.toLowerCase();
	if (value === undefined) return undefined;
	const choice = choices.find((entry) => entry === value);
	if (choice === undefined) {
		const list = choices.map((entry) => `"${entry}"`).join(', ');
		throw new ToolError(`"${name}" must be one of ${list}.`, `Send "${name}" as one of ${list}.`);
	}
	return choice;
}

/** Tags sent as a list or as one text with commas. */
export function tagsArgument(args: ToolArguments, name: string): string | undefined {
	const value = given(args, name);
	if (value === undefined) return undefined;
	if (typeof value === 'string') return value;
	if (Array.isArray(value) && value.every((entry) => typeof entry === 'string')) {
		return value.join(',');
	}
	throw new ToolError(
		`"${name}" must be a list of words.`,
		`Send "${name}" as a list of strings such as ["cinema", "with friends"].`
	);
}
