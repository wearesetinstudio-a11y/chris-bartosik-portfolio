import { onScrollFrame } from './scrollFrame.ts';

type LogoScrollWindow = Window &
	typeof globalThis & {
		__logoScrollCleanup?: () => void;
	};

const MAX_TILT = 20;
const FOLLOW = 0.22;
const SETTLE = 0.14;
const VELOCITY_TO_TILT = 4.2;

export function initLogoScroll() {
	const logoWindow = window as LogoScrollWindow;
	logoWindow.__logoScrollCleanup?.();
	logoWindow.__logoScrollCleanup = undefined;

	const cubes = [...document.querySelectorAll<HTMLElement>('[data-logo-cube]')];
	if (!cubes.length) return;

	const rotations = cubes.map(() => 0);
	let lastY = window.scrollY || document.documentElement.scrollTop || 0;
	let tiltTarget = 0;
	let rafId = 0;
	let running = false;

	const apply = () => {
		cubes.forEach((cube, index) => {
			const inner = cube.querySelector<HTMLElement>('[data-logo-cube-inner]');
			if (!inner) return;
			inner.style.transform = `rotate(${rotations[index].toFixed(2)}deg)`;
		});
	};

	const tick = () => {
		let moving = Math.abs(tiltTarget) > 0.05;
		tiltTarget *= 0.86;

		for (let i = 0; i < rotations.length; i++) {
			const goal = i === 0 ? tiltTarget : rotations[i - 1];
			const ease = i === 0 ? FOLLOW : SETTLE;
			rotations[i] += (goal - rotations[i]) * ease;
			if (Math.abs(rotations[i]) > 0.05 || Math.abs(goal) > 0.05) moving = true;
		}

		apply();

		if (moving) {
			rafId = window.requestAnimationFrame(tick);
			return;
		}

		rotations.fill(0);
		tiltTarget = 0;
		apply();
		running = false;
		rafId = 0;
	};

	const start = () => {
		if (running) return;
		running = true;
		rafId = window.requestAnimationFrame(tick);
	};

	const onScroll = () => {
		const y = window.scrollY || document.documentElement.scrollTop || 0;
		const dy = y - lastY;
		lastY = y;
		if (Math.abs(dy) < 0.2) return;

		const next = Math.max(-MAX_TILT, Math.min(MAX_TILT, dy * VELOCITY_TO_TILT));
		tiltTarget = tiltTarget * 0.35 + next * 0.65;
		start();
	};

	apply();
	const stopScroll = onScrollFrame(onScroll);

	logoWindow.__logoScrollCleanup = () => {
		stopScroll();
		if (rafId) window.cancelAnimationFrame(rafId);
		running = false;
	};
}
