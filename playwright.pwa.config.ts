import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
	testDir: './tests/e2e',
	testMatch: 'pwa.spec.ts',
	use: {
		...devices['Desktop Chrome'],
		baseURL: 'http://127.0.0.1:5182'
	},
	webServer: {
		command: 'node tests/e2e/pwa-server.mjs',
		url: 'http://127.0.0.1:5182/__pwa_ready',
		reuseExistingServer: false
	}
});
