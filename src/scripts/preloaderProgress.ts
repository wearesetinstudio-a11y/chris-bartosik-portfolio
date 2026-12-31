import { applyLogoShake, resetLogoShake } from './logoShake.ts';
import { prefersReducedMotion, wait } from './sygnetFlipAnimation.ts';

export const PROGRESS_COUNT_MS = 1800;
const PROGRESS_HOLD_MS = 180;
const PROGRESS_HIDE_MS = 220;

let progressRunId = 0;
let progressRaf = 0;
let shakeRaf = 0;
let currentProgress = 0;

function getProgressValue(overlay: HTMLElement): HTMLElement | null {
	return overlay.querySelector<HTMLElement>('[data-overlay-progress]');
}

function getProgressRoot(overlay: HTMLElement): HTMLElement | null {
	return overlay.querySelector<HTMLElement>('.page-transition-progress');
}

function getTiles(overlay: HTMLElement): HTMLElement[] {
	return Array.from(overlay.querySelectorAll<HTMLElement>('[data-overlay-tile]'));
}

function setProgress(overlay: HTMLElement, value: number) {
	currentProgress = value;
	const el = getProgressValue(overlay);
	if (el) el.textContent = `${value}%`;
}

function resetTiles(overlay: HTMLElement) {
	resetLogoShake(getTiles(overlay));
}

function shakeTiles(overlay: HTMLElement) {
	applyLogoShake(getTiles(overlay), (currentProgress / 100) ** 2);
}

function stopProgressAnimation() {
	if (progressRaf) {
		cancelAnimationFrame(progressRaf);
		progressRaf = 0;
	}
}

function stopShakeAnimation() {
	if (shakeRaf) {
		cancelAnimationFrame(shakeRaf);
		shakeRaf = 0;
	}
}

function startShakeAnimation(overlay: HTMLElement, runId: number) {
	stopShakeAnimation();

	const tick = () => {
		if (runId !== progressRunId) return;
		shakeTiles(overlay);
		shakeRaf = requestAnimationFrame(tick);
	};

	shakeRaf = requestAnimationFrame(tick);
}

export function resetOverlayProgress(overlay: HTMLElement) {
	progressRunId += 1;
	stopProgressAnimation();
	stopShakeAnimation();
	setProgress(overlay, 0);
	resetTiles(overlay);
	getProgressRoot(overlay)?.classList.remove('is-exiting');
}

export async function playOverlayProgress(overlay: HTMLElement): Promise<void> {
	const runId = ++progressRunId;
	stopProgressAnimation();
	stopShakeAnimation();
	setProgress(overlay, 0);
	resetTiles(overlay);
	getProgressRoot(overlay)?.classList.remove('is-exiting');

	if (prefersReducedMotion()) {
		setProgress(overlay, 100);
		await wait(200);
		return;
	}

	startShakeAnimation(overlay, runId);

	await new Promise<void>((resolve) => {
		const start = performance.now();

		const tick = (now: number) => {
			if (runId !== progressRunId) {
				resolve();
				return;
			}

			const t = Math.min(1, (now - start) / PROGRESS_COUNT_MS);
			const eased = 1 - (1 - t) ** 3;
			setProgress(overlay, Math.round(eased * 100));

			if (t < 1) {
				progressRaf = requestAnimationFrame(tick);
				return;
			}

			progressRaf = 0;
			setProgress(overlay, 100);
			resolve();
		};

		progressRaf = requestAnimationFrame(tick);
	});

	if (runId !== progressRunId) return;
	await wait(PROGRESS_HOLD_MS);
}

export async function hideOverlayProgress(overlay: HTMLElement): Promise<void> {
	const root = getProgressRoot(overlay);
	stopShakeAnimation();
	resetTiles(overlay);
	if (!root) return;

	root.classList.add('is-exiting');
	await wait(PROGRESS_HIDE_MS);
}
