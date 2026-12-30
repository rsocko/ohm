import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAiConfig, saveAiConfig, toSafeAiConfig } from '#lib/server/ai-config.ts';
import type { LlmProvider, SecretUpdateAction } from '#lib/server/ai-config.ts';
import { authorizeAiSettingsRequest } from '#lib/server/ai-settings-auth.ts';

export const GET: RequestHandler = async ({ request }) => {
	const unauthorized = authorizeAiSettingsRequest(request);
	if (unauthorized) return unauthorized;

	const config = await getAiConfig();
	return json(toSafeAiConfig(config));
};

export const POST: RequestHandler = async ({ request }) => {
	const unauthorized = authorizeAiSettingsRequest(request);
	if (unauthorized) return unauthorized;

	const body = (await request.json()) as {
		enabled?: boolean;
		llmProvider?: LlmProvider;
		ollamaUrl?: string;
		ollamaModel?: string;
		compatibleUrl?: string;
		compatibleModel?: string;
		compatibleApiKeyAction?: SecretUpdateAction;
		compatibleApiKeyValue?: string;
		askApiKeyAction?: SecretUpdateAction | 'regenerate';
		askApiKeyValue?: string;
		askAuthRequired?: boolean;
	};

	try {
		const config = await saveAiConfig({
			enabled: body.enabled,
			llmProvider: body.llmProvider,
			ollamaUrl: body.ollamaUrl,
			ollamaModel: body.ollamaModel,
			compatibleUrl: body.compatibleUrl,
			compatibleModel: body.compatibleModel,
			compatibleApiKeyAction: body.compatibleApiKeyAction,
			compatibleApiKeyValue: body.compatibleApiKeyValue,
			askApiKeyAction: body.askApiKeyAction,
			askApiKeyValue: body.askApiKeyValue,
			askAuthRequired: body.askAuthRequired
		});

		return json(toSafeAiConfig(config));
	} catch (error) {
		return json(
			{ error: error instanceof Error ? error.message : 'Invalid AI configuration.' },
			{ status: 400 }
		);
	}
};
