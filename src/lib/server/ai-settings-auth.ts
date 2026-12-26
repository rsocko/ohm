import { env } from '$env/dynamic/private';
import { timingSafeEqual } from 'node:crypto';

function safeEqual(left: string, right: string): boolean {
	const leftBuffer = Buffer.from(left);
	const rightBuffer = Buffer.from(right);

	return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function getAdminKey(request: Request): string {
	const authorization = request.headers.get('authorization');
	if (authorization?.toLowerCase().startsWith('bearer ')) {
		return authorization.slice(7).trim();
	}

	return request.headers.get('x-admin-api-key')?.trim() || '';
}

export function authorizeAiSettingsRequest(request: Request): Response | null {
	const configuredKey = env.AI_SETTINGS_ADMIN_KEY?.trim() || '';

	if (!configuredKey) {
		return Response.json(
			{ error: 'AI settings administration is not configured.' },
			{ status: 503 }
		);
	}

	const requestKey = getAdminKey(request);
	if (!requestKey || !safeEqual(configuredKey, requestKey)) {
		return Response.json({ error: 'Unauthorized' }, { status: 401 });
	}

	return null;
}
