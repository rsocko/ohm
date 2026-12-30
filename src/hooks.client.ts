import { registerSW } from 'virtual:pwa-register';

export const init = () => {
	registerSW({
		immediate: true,
		onRegisterError(error) {
			console.error('Service worker registration failed:', error);
		}
	});
};
