import type { PageServerLoad } from './$types';
import { getPrinterConfig } from '#lib/server/printer-config.ts';

// AI settings are loaded client-side only after administrator authentication.
export const load: PageServerLoad = async () => {
	const printerConfig = await getPrinterConfig().catch(() => ({
		tapeWidthMm: 15,
		labelLengthMm: null,
		defaultCircuitFormat: 'compact' as const,
		density: 'normal',
		dpi: 203,
		serviceUuid: '',
		writeCharUuid: '',
		chunkSize: 100,
		chunkDelayMs: 20,
		updatedAt: null
	}));
	return { printerConfig };
};
