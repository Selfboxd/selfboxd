import { expect, test } from '@playwright/test';
import { createAccount, signIn } from './support/accounts';

test.describe('TMDB reviews', () => {
	test.beforeEach(async ({ page, request }) => {
		await signIn(page, await createAccount(request));
	});

	test('show the three latest reviews of a film, as text', async ({ page }) => {
		await page.goto('/film/78');
		const reviews = page.getByRole('region', { name: 'Reviews on TMDB' });
		await expect(reviews.getByRole('listitem')).toHaveCount(3);
		await expect(reviews.getByRole('link', { name: 'Rachael' })).toHaveAttribute(
			'href',
			'https://www.themoviedb.org/review/r2'
		);
		await expect(reviews.getByText('More human than human.')).toBeVisible();
		await expect(reviews.getByText('A classic.')).toBeVisible();
		await expect(reviews.getByText('An old review, the fourth by date.')).toHaveCount(0);
		await expect(reviews.locator('img')).toHaveCount(1);
		await expect(reviews.getByRole('link', { name: 'More on TMDB' })).toHaveAttribute(
			'href',
			'https://www.themoviedb.org/movie/78/reviews'
		);
	});

	test('show the reviews of a series and nothing for a work without any', async ({ page }) => {
		await page.goto('/series/1400');
		await expect(
			page.getByRole('region', { name: 'Reviews on TMDB' }).getByText('Retired? Not anymore.')
		).toBeVisible();

		await page.goto('/film/335984');
		await expect(page.getByRole('region', { name: 'Your actions' })).toBeVisible();
		await expect(page.getByRole('region', { name: 'Reviews on TMDB' })).toHaveCount(0);
	});
});
