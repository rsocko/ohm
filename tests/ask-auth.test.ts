import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiConfig } from '#lib/server/ai-config.ts';

let mockConfig: AiConfig;
const askElectrical = vi.fn();

vi.mock('#lib/server/ai-config.ts', () => ({
	getAiConfig: async () => mockConfig
}));

vi.mock('#lib/server/ai.ts', () => ({
	askElectrical
}));

function baseConfig(overrides: Partial<AiConfig> = {}): AiConfig {
	return {
		enabled: true,
		llmProvider: 'ollama',
		ollamaUrl: 'http://localhost:11434',
		ollamaModel: 'qwen3:8b',
		compatibleUrl: 'http://bifrost:8080/v1',
		compatibleApiKey: '',
		compatibleModel: 'gpt-4o-mini',
		askApiKey: 'shortcut-key',
		askAuthRequired: true,
		updatedAt: null,
		...overrides
	};
}

async function postAsk(headers: HeadersInit = {}) {
	const { POST } = await import('../src/routes/api/ask/+server');
	return POST({
		request: new Request('http://localhost/api/ask', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', ...headers },
			body: JSON.stringify({ question: 'Which circuit powers the kitchen?' })
		})
	} as never);
}

describe('/api/ask authentication', () => {
	beforeEach(() => {
		mockConfig = baseConfig();
		askElectrical.mockReset();
		askElectrical.mockResolvedValue({
			answer: 'Circuit 12.',
			sources: [],
			model: 'qwen3:8b'
		});
	});

	it('rejects missing and incorrect credentials when authentication is required', async () => {
		expect((await postAsk()).status).toBe(401);
		expect((await postAsk({ Authorization: 'Bearer wrong-key' })).status).toBe(401);
		expect(askElectrical).not.toHaveBeenCalled();
	});

	it('accepts the existing bearer and x-api-key credential formats', async () => {
		expect((await postAsk({ Authorization: 'Bearer shortcut-key' })).status).toBe(200);
		expect((await postAsk({ 'x-api-key': 'shortcut-key' })).status).toBe(200);
		expect(askElectrical).toHaveBeenCalledTimes(2);
	});

	it('continues to allow requests when ask authentication is explicitly disabled', async () => {
		mockConfig = baseConfig({ askApiKey: '', askAuthRequired: false });

		expect((await postAsk()).status).toBe(200);
		expect(askElectrical).toHaveBeenCalledOnce();
	});
});
