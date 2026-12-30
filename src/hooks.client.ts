import { registerSW } from 'virtual:pwa-register';

export const init: import('@sveltejs/kit/hooks').ClientInit = () => {
	registerSW({
		immediate: true,
		onRegisterError(error) {
			console.error('Service worker registration failed:', error);
		}
	});
};
