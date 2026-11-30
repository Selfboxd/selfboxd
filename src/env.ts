import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	DATA_DIR: {
		description: 'Directory holding the database, uploaded images and keys.',
		schema: (value) => value || './data'
	},
	TMDB_API_URL: {
		description: 'Base URL of the TMDB API.',
		schema: (value) => value || 'https://api.themoviedb.org/3'
	},
	MDBLIST_API_URL: {
		description: 'Base URL of the MDBList API.',
		schema: (value) => value || 'https://api.mdblist.com'
	},
	JOURNAL_FEED_URL: {
		description: 'Address of the RSS feed shown on the Journal page.',
		schema: (value) => value || 'https://letterboxd.com/journal/rss/'
	},
	LETTERBOXD_URL: {
		description: 'Address of Letterboxd, read for the optional community ratings and reviews.',
		schema: (value) => value || 'https://letterboxd.com'
	},
	PLATFORM_URL: {
		description: 'Address of the Selfboxd platform hosting public profiles and shared lists.',
		schema: (value) => value || 'https://sbxd.link'
	},
	TMDB_IMAGE_URL: {
		description: 'Base URL of the TMDB image host.',
		public: true,
		schema: (value) => value || 'https://image.tmdb.org/t/p'
	}
});
