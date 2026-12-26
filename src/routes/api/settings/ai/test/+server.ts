import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { testLlmConnection } from '$lib/server/ai';
import type { LlmProvider } from '$lib/server/ai-config';
import { authorizeAiSettingsRequest } from '$lib/server/ai-settings-auth';

export const POST: RequestHandler = async ({ request }) => {
	const unauthorized = authorizeAiSettingsRequest(request);
	if (unauthorized) return unauthorized;

	const body = (await request.json()) as {
		llmProvider?: LlmProvider;
		ollamaUrl?: string;
		ollamaModel?: string;
		compatibleUrl?: string;
		compatibleApiKey?: string;
		compatibleModel?: string;
	};

	try {
		const status = await testLlmConnection(body);
		return json(status);
	} catch {
		return json(
			{
				connected: false,
				message: 'Connection test failed.',
				provider: body.llmProvider || '',
				model: '',
				model_available: null,
				available_models: [],
				chat_completions_available: false,
				models_endpoint_available: false
			},
			{ status: 500 }
		);
	}
};
