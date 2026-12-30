import { expect, test } from '@playwright/test';

test('production PWA registers and caches the configured runtime routes', async ({ page, context }) => {
	page.on('console', (message) => {
		if (message.type() === 'error') console.error('Browser:', message.text());
	});
	page.on('pageerror', (error) => console.error('Browser:', error));
	page.on('requestfailed', (request) => console.error('Request failed:', request.url(), request.failure()?.errorText));
	await page.goto('/');
	const workerResponse = await page.request.get('/sw.js');
	expect(workerResponse.status()).toBe(200);
	await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()))).toBe(true);
	await page.evaluate(() => navigator.serviceWorker.ready);
	await page.reload();
	await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

	const manifest = await page.locator('link[rel="manifest"]').getAttribute('href');
	expect(manifest).toBe('/manifest.json');
	const manifestResponse = await page.request.get(manifest!);
	expect((await manifestResponse.json()).name).toBe('Ωhm');

	const urls = [
		'/api/nocodb?action=records&table=__pwa_smoke',
		'/api/image?path=__pwa_smoke'
	];
	const online = await page.evaluate(async (paths) => Promise.all(
		paths.map(async (path) => (await fetch(path)).text())
	), urls);
	await expect.poll(() => page.evaluate(async (paths) => Promise.all([
		caches.open('nocodb-data').then((cache) => cache.match(paths[0]).then(Boolean)),
		caches.open('nocodb-images').then((cache) => cache.match(paths[1]).then(Boolean))
	]), urls)).toEqual([true, true]);

	await context.setOffline(true);
	const offline = await page.evaluate(async (paths) => Promise.all(
		paths.map(async (path) => (await fetch(path)).text())
	), urls);
	expect(offline).toEqual(online);
});
