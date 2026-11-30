import { expect, test } from '@playwright/test';
import { apiSignIn, bearer, createAccount, signIn } from './support/accounts';

test.describe('Letterboxd community', () => {
	test('stays off until the account turns it on, with a warning', async ({ page, request }) => {
		const account = await createAccount(request);
		await signIn(page, account);

		await page.goto('/film/78');
		await expect(page.getByRole('region', { name: 'Your actions' })).toBeVisible();
		await expect(page.getByText('Letterboxd community')).toHaveCount(0);
		const token = await apiSignIn(request, account);
		const off = await request.get('/api/v1/films/78/letterboxd', { headers: bearer(token) });
		expect(off.status()).toBe(403);

		await page.goto('/settings/preferences');
		await expect(page.getByText(/Use at your own risk/)).toBeVisible();
		await expect(page.getByText(/rate limiting/)).toBeVisible();
		await page.getByLabel('Show what Letterboxd members think').check();
		await expect(page.getByRole('status')).toHaveText('Your preferences have been saved.');
		await page.reload();
		await expect(page.getByLabel('Show what Letterboxd members think')).toBeChecked();
	});

	test('shows the ratings and the reviews of Letterboxd members on a film', async ({
		page,
		request
	}) => {
		await signIn(page, await createAccount(request));
		await page.goto('/settings/preferences');
		await page.getByLabel('Show what Letterboxd members think').check();
		await expect(page.getByRole('status')).toHaveText('Your preferences have been saved.');

		await page.goto('/film/78');
		const ratings = page.getByRole('region', { name: 'Ratings on Letterboxd' });
		await expect(ratings.getByText('4.2')).toBeVisible();
		await expect(ratings.getByRole('list', { name: 'Ratings' }).getByRole('button')).toHaveCount(
			10
		);

		const popular = page.getByRole('region', { name: 'Popular reviews' });
		const recent = page.getByRole('region', { name: 'Recent reviews' });
		await expect(popular.getByRole('link', { name: 'Ada L.' })).toHaveAttribute(
			'href',
			'http://localhost:4178/ada/film/blade-runner/'
		);
		await expect(popular.getByText('Tears in rain.')).toBeVisible();
		await expect(popular.getByText('The best noir & more.')).toBeVisible();
		await expect(popular.getByText('Not for me.')).toHaveCount(0);
		await popular.getByRole('button', { name: /Contains spoilers/ }).click();
		await expect(popular.getByText('Not for me.')).toBeVisible();
		await expect(popular.getByText('Fourth one, left out.')).toHaveCount(0);
		await expect(popular.getByText('12,034 likes')).toBeVisible();
		await expect(popular.getByText('233')).toBeVisible();
		await expect(popular.getByRole('link', { name: 'More on Letterboxd' })).toHaveAttribute(
			'href',
			'http://localhost:4178/film/blade-runner/reviews/by/activity/'
		);
		await expect(recent.getByText('Seen it again tonight.')).toBeVisible();

		await page.goto('/film/335984');
		await expect(page.getByRole('region', { name: 'Your actions' })).toBeVisible();
		await expect(page.getByRole('region', { name: 'Popular reviews' })).toHaveCount(0);
	});
});
