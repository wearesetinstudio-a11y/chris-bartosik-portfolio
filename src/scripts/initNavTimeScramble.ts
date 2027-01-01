import { formatPanamaClock } from './initHeroTime.ts';
import { t } from '../utils/i18n.ts';

const HOLD_MS = 3000;
const SCRAMBLE_MS = 980;
const GMT_LABEL = '(GMT-5)';
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

type NavTimeWindow = Window &
	typeof globalThis & {
		__navTimeInterval?: number;
		__navTimeScrambleCleanup?: () => void;
	};

let cleanupNavTimeScramble: (() => void) | null = null;

function prefersReducedMotion() {
	return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function randomGlyph() {
	return GLYPHS[Math.floor(Math.random() * GLYPHS.length)] ?? 'A';
}

function scrambleFrame(target: string, progress: number) {
	const settledCount = Math.floor(progress * target.length);
	let output = '';

	for (let i = 0; i < target.length; i += 1) {
		const char = target[i] ?? '';
		if (char === ' ') {
			output += ' ';
			continue;
		}
		output += i < settledCount ? char : randomGlyph();
	}

	return output;
}

export function initNavTimeScramble() {
	const navWindow = window as NavTimeWindow;
	cleanupNavTimeScramble?.();
	cleanupNavTimeScramble = null;
	navWindow.__navTimeScrambleCleanup?.();
	navWindow.__navTimeScrambleCleanup = undefined;

	const nodes = document.querySelectorAll<HTMLElement>('[data-nav-time]');
	const locationNodes = document.querySelectorAll<HTMLElement>('[data-nav-location]');
	if (!nodes.length) return;

	let showingGmt = false;
	let scrambling = false;
	let holdTimer = 0;
	let raf = 0;
	let runId = 0;

	const setLabel = (label: string) => {
		nodes.forEach((node) => {
			node.textContent = label;
		});
	};

	const setLocation = (label: string) => {
		locationNodes.forEach((node) => {
			node.textContent = label;
		});
	};

	const currentPhrase = () => (showingGmt ? GMT_LABEL : formatPanamaClock());
	const currentLocation = () => (showingGmt ? t('nav.locationAlt') : t('nav.location'));

	const stopMotion = () => {
		window.clearTimeout(holdTimer);
		holdTimer = 0;
		if (raf) {
			window.cancelAnimationFrame(raf);
			raf = 0;
		}
		scrambling = false;
	};

	const schedule = () => {
		window.clearTimeout(holdTimer);
		const currentRun = runId;
		holdTimer = window.setTimeout(() => {
			changePhrase(currentRun);
		}, HOLD_MS);
	};

	const changePhrase = (currentRun: number) => {
		if (currentRun !== runId) return;

		showingGmt = !showingGmt;
		const target = currentPhrase();

		if (prefersReducedMotion()) {
			scrambling = false;
			setLabel(target);
			setLocation(currentLocation());
			schedule();
			return;
		}

		scrambling = true;
		const startedAt = performance.now();

		const tick = (now: number) => {
			if (currentRun !== runId) return;

			const nextTarget = currentPhrase();
			const nextLocation = currentLocation();
			const progress = Math.min(1, (now - startedAt) / SCRAMBLE_MS);
			setLabel(progress >= 1 ? nextTarget : scrambleFrame(nextTarget, progress));
			setLocation(progress >= 1 ? nextLocation : scrambleFrame(nextLocation, progress));

			if (progress < 1) {
				raf = window.requestAnimationFrame(tick);
				return;
			}

			raf = 0;
			scrambling = false;
			schedule();
		};

		raf = window.requestAnimationFrame(tick);
	};

	const tickClock = () => {
		if (showingGmt || scrambling) return;
		setLabel(formatPanamaClock());
	};

	tickClock();
	window.clearInterval(navWindow.__navTimeInterval);
	navWindow.__navTimeInterval = window.setInterval(tickClock, 1000);

	runId += 1;
	schedule();

	const cleanup = () => {
		runId += 1;
		stopMotion();
		window.clearInterval(navWindow.__navTimeInterval);
		navWindow.__navTimeInterval = undefined;
		showingGmt = false;
		setLabel(formatPanamaClock());
		setLocation(t('nav.location'));
	};

	cleanupNavTimeScramble = cleanup;
	navWindow.__navTimeScrambleCleanup = cleanup;
}
