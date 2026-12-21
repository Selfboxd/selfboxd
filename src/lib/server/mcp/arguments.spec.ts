import { describe, expect, it } from 'vitest';
import {
	choiceArgument,
	flagArgument,
	integerArgument,
	requiredText,
	tagsArgument,
	textArgument,
	ToolError
} from './arguments';
import { parseTitleId } from './titles';

describe('tool arguments', () => {
	it('reads text, trimmed, and treats blanks as absent', () => {
		expect(textArgument({ a: '  Blade Runner ' }, 'a')).toBe('Blade Runner');
		expect(textArgument({ a: 78 }, 'a')).toBe('78');
		expect(textArgument({ a: '' }, 'a')).toBeUndefined();
		expect(textArgument({ a: null }, 'a')).toBeUndefined();
		expect(() => requiredText({}, 'a')).toThrow(ToolError);
	});

	it('reads whole numbers, also sent as text, within their range', () => {
		const range = { min: 1, max: 10 };
		expect(integerArgument({ a: 8 }, 'a', range)).toBe(8);
		expect(integerArgument({ a: ' 8 ' }, 'a', range)).toBe(8);
		expect(integerArgument({}, 'a', range)).toBeUndefined();
		for (const value of [4.5, 11, 0, 'eight', true]) {
			expect(() => integerArgument({ a: value }, 'a', range)).toThrow(ToolError);
		}
	});

	it('reads a yes or no however a model spells it', () => {
		for (const value of [true, 'true', 'TRUE', 'yes', 1, '1']) {
			expect(flagArgument({ a: value }, 'a')).toBe(true);
		}
		for (const value of [false, 'false', 'No', 0]) {
			expect(flagArgument({ a: value }, 'a')).toBe(false);
		}
		expect(() => flagArgument({ a: 'maybe' }, 'a')).toThrow(ToolError);
	});

	it('reads one of a few words and names them when refusing', () => {
		expect(choiceArgument({ a: 'Film' }, 'a', ['film', 'series'])).toBe('film');
		expect(() => choiceArgument({ a: 'book' }, 'a', ['film', 'series'])).toThrow(
			/"film", "series"/
		);
	});

	it('reads tags as a list or as text with commas', () => {
		expect(tagsArgument({ a: ['cinema', 'friends'] }, 'a')).toBe('cinema,friends');
		expect(tagsArgument({ a: 'cinema, friends' }, 'a')).toBe('cinema, friends');
		expect(tagsArgument({ a: [] }, 'a')).toBe('');
		expect(() => tagsArgument({ a: [1] }, 'a')).toThrow(ToolError);
	});
});

describe('parseTitleId', () => {
	it('reads the identifier of a film or a series, whatever word names its kind', () => {
		expect(parseTitleId('film:78')).toEqual({ kind: 'film', id: '78' });
		expect(parseTitleId(' Movie: 78 ')).toEqual({ kind: 'film', id: '78' });
		expect(parseTitleId('series:1400')).toEqual({ kind: 'series', id: '1400' });
		expect(parseTitleId('tv/1400')).toEqual({ kind: 'series', id: '1400' });
	});

	it('leaves a name alone', () => {
		expect(parseTitleId('Blade Runner')).toBeUndefined();
		expect(parseTitleId('Film 2049 the sequel')).toBeUndefined();
		expect(parseTitleId('78')).toBeUndefined();
	});
});
