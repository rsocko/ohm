import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('AI settings authorization', () => {
	const originalAdminKey = process.env.AI_SETTINGS_ADMIN_KEY;

	beforeEach(() => {
		vi.resetModules();
		process.env.AI_SETTINGS_ADMIN_KEY = 'admin-secret';
	});

	afterEach(() => {
		vi.restoreAllMocks();
		if (originalAdminKey === undefined) delete process.env.AI_SETTINGS_ADMIN_KEY;
		else process.env.AI_SETTINGS_ADMIN_KEY = originalAdminKey;
	});

	it('rejects missing and incorrect administrator credentials', async () => {
		const { authorizeAiSettingsRequest } = await import('#lib/server/ai-settings-auth.ts');

		expect(
			authorizeAiSettingsRequest(new Request('http://localhost/api/settings/ai'))?.status
		).toBe(401);
		expect(
			authorizeAiSettingsRequest(
				new Request('http://localhost/api/settings/ai', {
					headers: { Authorization: 'Bearer wrong-key' }
				})
			)?.status
		).toBe(401);
	});

	it('accepts bearer and explicit admin-key headers', async () => {
		const { authorizeAiSettingsRequest } = await import('#lib/server/ai-settings-auth.ts');

		expect(
			authorizeAiSettingsRequest(
				new Request('http://localhost/api/settings/ai', {
					headers: { Authorization: 'Bearer admin-secret' }
				})
			)
		).toBeNull();
		expect(
			authorizeAiSettingsRequest(
				new Request('http://localhost/api/settings/ai', {
					headers: { 'x-admin-api-key': 'admin-secret' }
				})
			)
		).toBeNull();
	});

	it('fails closed when no administrator credential is configured', async () => {
		delete process.env.AI_SETTINGS_ADMIN_KEY;
		vi.resetModules();
		const { authorizeAiSettingsRequest } = await import('#lib/server/ai-settings-auth.ts');

		const response = authorizeAiSettingsRequest(
			new Request('http://localhost/api/settings/ai', {
				headers: { Authorization: 'Bearer any-key' }
			})
		);
		expect(response?.status).toBe(503);
		await expect(response?.json()).resolves.toEqual({
			error: 'AI settings administration is not configured.'
		});
	});

	it('protects the settings and connection-test routes before calling credential-bearing code', async () => {
		const getAiConfig = vi.fn();
		const testLlmConnection = vi.fn();
		vi.doMock('#lib/server/ai-config.ts', () => ({
			getAiConfig,
			saveAiConfig: vi.fn(),
			toSafeAiConfig: vi.fn()
		}));
		vi.doMock('#lib/server/ai.ts', () => ({ testLlmConnection }));

		const settingsRoute = await import('../src/routes/api/settings/ai/+server');
		const testRoute = await import('../src/routes/api/settings/ai/test/+server');
		const unauthorizedRequest = new Request('http://localhost/api/settings/ai', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: '{}'
		});

		expect((await settingsRoute.GET({ request: unauthorizedRequest } as never)).status).toBe(401);
		expect((await settingsRoute.POST({ request: unauthorizedRequest } as never)).status).toBe(401);
		expect((await testRoute.POST({ request: unauthorizedRequest } as never)).status).toBe(401);
		expect(getAiConfig).not.toHaveBeenCalled();
		expect(testLlmConnection).not.toHaveBeenCalled();
	});

	it('returns only the sanitized settings shape to an authorized administrator', async () => {
		const secretConfig = {
			enabled: true,
			llmProvider: 'openai-compatible',
			ollamaUrl: 'http://ollama:11434',
			ollamaModel: 'qwen3:8b',
			compatibleUrl: 'http://bifrost:8080/v1',
			compatibleApiKey: 'bifrost-virtual-key',
			compatibleModel: 'gpt-4o-mini',
			askApiKey: 'shortcut-key',
			askAuthRequired: true,
			updatedAt: null
		};
		vi.doMock('#lib/server/ai-config.ts', () => ({
			getAiConfig: vi.fn().mockResolvedValue(secretConfig),
			saveAiConfig: vi.fn(),
			toSafeAiConfig: (config: typeof secretConfig) => ({
				enabled: config.enabled,
				llmProvider: config.llmProvider,
				ollamaUrl: config.ollamaUrl,
				ollamaModel: config.ollamaModel,
				compatibleUrl: config.compatibleUrl,
				compatibleModel: config.compatibleModel,
				compatibleApiKeyConfigured: Boolean(config.compatibleApiKey),
				askApiKeyConfigured: Boolean(config.askApiKey),
				askAuthRequired: config.askAuthRequired,
				updatedAt: config.updatedAt
			})
		}));

		const { GET } = await import('../src/routes/api/settings/ai/+server');
		const response = await GET({
			request: new Request('http://localhost/api/settings/ai', {
				headers: { Authorization: 'Bearer admin-secret' }
			})
		} as never);
		const body = await response.json();

		expect(response.status).toBe(200);
		expect(body.compatibleApiKeyConfigured).toBe(true);
		expect(body.askApiKeyConfigured).toBe(true);
		expect(body).not.toHaveProperty('compatibleApiKey');
		expect(body).not.toHaveProperty('askApiKey');
	});
});
