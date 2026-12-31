import { applyLogoShake, resetLogoShake } from './logoShake.ts';

type LogoShakeWindow = Window &
	typeof globalThis & {
		__logoShakeCleanup?: () => void;
	};

function canHoverShake() {
	return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

export function initLogoShake() {
	const shakeWindow = window as LogoShakeWindow;
	shakeWindow.__logoShakeCleanup?.();
	shakeWindow.__logoShakeCleanup = undefined;

	const logo = document.getElementById('site-logo');
	if (!logo || !canHoverShake()) return;

	const tiles = Array.from(logo.querySelectorAll<HTMLElement>('.site-header__logo-letter'));
	if (!tiles.length) return;

	let rafId = 0;
	let shaking = false;

	const stop = () => {
		shaking = false;
		if (rafId) {
			cancelAnimationFrame(rafId);
			rafId = 0;
		}
		resetLogoShake(tiles);
	};

	const tick = () => {
		if (!shaking) return;
		applyLogoShake(tiles, 1);
		rafId = requestAnimationFrame(tick);
	};

	const start = () => {
		if (shaking) return;
		shaking = true;
		rafId = requestAnimationFrame(tick);
	};

	logo.addEventListener('mouseenter', start);
	logo.addEventListener('mouseleave', stop);
	logo.addEventListener('focus', start);
	logo.addEventListener('blur', stop);

	shakeWindow.__logoShakeCleanup = () => {
		logo.removeEventListener('mouseenter', start);
		logo.removeEventListener('mouseleave', stop);
		logo.removeEventListener('focus', start);
		logo.removeEventListener('blur', stop);
		stop();
	};
}
