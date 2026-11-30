import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

/** A fake Letterboxd that knows Blade Runner only, serving the pages the instance reads. */
const pages: Record<string, string> = {
	'/csi/film/blade-runner/rating-histogram/': 'rating-histogram.html',
	'/film/blade-runner/reviews/by/activity/': 'reviews-popular.html',
	'/film/blade-runner/reviews/by/added/': 'reviews-recent.html'
};

createServer((request, response) => {
	const path = new URL(request.url ?? '/', 'http://localhost').pathname;
	if (path === '/tmdb/78/') {
		response.writeHead(302, { location: '/film/blade-runner/' }).end();
		return;
	}
	const file = pages[path];
	if (!file) {
		response.writeHead(404).end();
		return;
	}
	response
		.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
		.end(readFileSync(join(import.meta.dirname, file), 'utf8'));
}).listen(Number(process.env.PORT));
