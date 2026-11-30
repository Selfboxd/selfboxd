import { parse, type HTMLElement } from 'node-html-parser';
import type { CommunityReview } from '../../catalog/community';

/**
 * Readers of Letterboxd pages, after the selectors of letterboxdpy (MIT, nmcassa/letterboxdpy).
 * Anything unexpected is left out rather than guessed.
 */

/** Reviews read from a page, the first ones only. */
const reviewLimit = 3;
/** Longest review kept, in characters. */
const reviewMaxLength = 4_000;

function text(element: HTMLElement | null): string {
	return element?.textContent.replace(/\s+/g, ' ').trim() ?? '';
}

/** A rating from its stars, such as "★★★½", as a value from 1 to 10. */
export function starsToRating(stars: string): number | null {
	const halves = (stars.match(/★/g)?.length ?? 0) * 2 + (stars.match(/½/g)?.length ?? 0);
	return halves >= 1 && halves <= 10 ? halves : null;
}

function absolute(origin: string, href: string | undefined): string | null {
	if (!href) return null;
	try {
		const url = new URL(href, origin);
		return url.origin === new URL(origin).origin ? url.toString() : null;
	} catch {
		return null;
	}
}

function review(article: HTMLElement, origin: string): CommunityReview | null {
	const username = article.getAttribute('data-person') ?? '';
	const url = absolute(origin, article.querySelector('a.context')?.getAttribute('href'));
	const body = article.querySelector('.body-text');
	if (!/^[A-Za-z0-9_]{1,40}$/.test(username) || !url || !body) return null;
	const paragraphs = body.querySelectorAll('p').map((paragraph) => text(paragraph));
	const content = (paragraphs.length > 0 ? paragraphs.filter(Boolean).join('\n\n') : text(body))
		.slice(0, reviewMaxLength)
		.trim();
	if (!content) return null;
	const label = article.querySelector('svg.glyph.-rating')?.getAttribute('aria-label') ?? '';
	const likes = Number(article.querySelector('.like-link-target')?.getAttribute('data-count'));
	const comments = count(text(article.querySelector('.comment-count, a[href$="#comments"]')));
	const avatar = article.querySelector('.avatar img, img.avatar')?.getAttribute('src') ?? '';
	return {
		username,
		displayName: text(article.querySelector('.displayname')).slice(0, 80) || username,
		rating: starsToRating(label),
		avatar: /^https:\/\/a\.ltrbxd\.com\/[\w./-]+$/.test(avatar) ? avatar : null,
		likes: Number.isInteger(likes) && likes >= 0 ? likes : 0,
		comments: comments ?? 0,
		text: content,
		spoilers:
			article.querySelector('.contains-spoilers') !== null || body.classList.contains('-hide'),
		url
	};
}

/** The first reviews of a reviews page of a film. */
export function parseReviews(html: string, origin: string): CommunityReview[] {
	return parse(html)
		.querySelectorAll('article.production-viewing')
		.flatMap((article) => {
			const read = review(article, origin);
			return read ? [read] : [];
		})
		.slice(0, reviewLimit);
}

function count(value: string): number | null {
	const match = /(\d[\d.,\s]*)/.exec(value);
	if (!match?.[1]) return null;
	const digits = match[1].replace(/[^\d]/g, '');
	return digits ? Number(digits) : null;
}

/** Ratings by half star and the weighted average, from the rating histogram of a film. */
export function parseHistogram(html: string): { average: number | null; ratings: number[] } | null {
	const root = parse(html);
	const bars = root.querySelectorAll('.rating-histogram-bar');
	if (bars.length !== 10) return null;
	const ratings = bars.map((bar) => {
		const link = bar.querySelector('a');
		const label =
			link?.getAttribute('data-original-title') ?? link?.getAttribute('title') ?? text(bar);
		return /^\s*No\s/i.test(label) ? 0 : (count(label) ?? 0);
	});
	const averageText = text(root.querySelector('.average-rating'));
	const average = Number.parseFloat(averageText.replace(',', '.'));
	return {
		average: Number.isFinite(average) && average > 0 && average <= 5 ? average * 2 : null,
		ratings
	};
}
