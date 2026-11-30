import { describe, expect, it } from 'vitest';
import { plainText, toReviews } from './reviews';

describe('TMDB reviews', () => {
	it('turns Markdown into plain text', () => {
		expect(
			plainText('**Bold** and _soft_ [link](https://x.y).\r\n\r\n\r\n# Title\n> quoted <b>tag</b>')
		).toBe('Bold and soft link.\n\nTitle\nquoted tag');
	});

	it('keeps the three latest reviews, TMDB pictures and TMDB links only', () => {
		const review = (id: string, created: string, extra: object = {}) => ({
			id,
			author: `Author ${id}`,
			author_details: { username: id, avatar_path: null, rating: null },
			content: `Text ${id}`,
			created_at: created,
			url: `https://www.themoviedb.org/review/${id}`,
			...extra
		});
		const result = toReviews({
			total_results: 5,
			results: [
				review('a', '2020-01-01'),
				review('b', '2024-01-01', {
					author_details: { username: 'b', avatar_path: '/b.jpg', rating: 7.5 }
				}),
				review('c', '2023-01-01', {
					author_details: { username: 'c', avatar_path: '/https://gravatar.com/c', rating: 0 }
				}),
				review('d', '2022-01-01', { url: 'https://evil.example/d' }),
				review('e', '2021-01-01')
			]
		});
		expect(result.total).toBe(5);
		expect(result.reviews.map((item) => item.username)).toEqual(['b', 'c', 'e']);
		expect(result.reviews[0]).toMatchObject({ avatarPath: '/b.jpg', rating: 8 });
		expect(result.reviews[1]).toMatchObject({ avatarPath: null, rating: null });
	});
});
