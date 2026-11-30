import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseHistogram, parseReviews, starsToRating } from './parse';

const fixtures = join(import.meta.dirname, '../../../../e2e/support/letterboxd');
const read = (name: string) => readFileSync(join(fixtures, name), 'utf8');
const origin = 'https://letterboxd.com';

describe('Letterboxd pages', () => {
	it('reads ratings from stars', () => {
		expect(starsToRating('★★★½')).toBe(7);
		expect(starsToRating('½')).toBe(1);
		expect(starsToRating('★★★★★')).toBe(10);
		expect(starsToRating('')).toBeNull();
	});

	it('reads the rating histogram and the weighted average', () => {
		expect(parseHistogram(read('rating-histogram.html'))).toEqual({
			average: 8.4,
			ratings: [120, 340, 410, 1200, 2300, 9800, 21000, 48000, 39000, 61000]
		});
		expect(parseHistogram('<ul><li class="rating-histogram-bar"></li></ul>')).toBeNull();
	});

	it('reads the first three reviews as text, leaving out what is malformed', () => {
		const popular = parseReviews(read('reviews-popular.html'), origin);
		expect(popular).toHaveLength(3);
		expect(popular[0]).toEqual({
			username: 'ada',
			displayName: 'Ada L.',
			rating: 10,
			avatar: 'https://a.ltrbxd.com/resized/avatar/upload/ada-0-80-0-80-crop.jpg',
			likes: 12034,
			comments: 233,
			text: 'All those moments.\n\nTears in rain.',
			spoilers: false,
			url: 'https://letterboxd.com/ada/film/blade-runner/'
		});
		expect(popular[1]?.text).toBe('The best noir & more.');
		expect(popular[1]?.avatar).toBeNull();
		expect(popular[1]?.comments).toBe(0);
		expect(popular[2]?.spoilers).toBe(true);

		const recent = parseReviews(read('reviews-recent.html'), origin);
		expect(recent.map((review) => review.username)).toEqual(['joan', 'alan']);
		expect(recent[1]?.rating).toBeNull();
	});

	it('keeps only review links of Letterboxd itself', () => {
		const html = read('reviews-recent.html').replace(
			'href="/joan/film/blade-runner/"',
			'href="https://evil.example/joan"'
		);
		expect(parseReviews(html, origin).map((review) => review.username)).toEqual(['alan']);
	});
});
