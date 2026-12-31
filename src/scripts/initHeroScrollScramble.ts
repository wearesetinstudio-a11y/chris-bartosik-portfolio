const HOLD_MS = 3000;
const SCRAMBLE_MS = 980;
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const SCRAMBLE_LABELS = [
	{ selector: '[data-hero-scroll-text]', phrases: ['SCROLL DOWN', 'INTO THE PIXELS'] },
	{ selector: '[data-hero-grab-text]', phrases: ['GRAB STICKER', 'FROM MY TOOL KIT'] },
] as const;

let cleanupHeroScrollScramble: (() => void) | null = null;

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

function bindScrambleLabel(textEl: HTMLElement, phrases: readonly string[]) {
	let runId = 0;
	let phraseIndex = 0;
	let holdTimer = 0;
	let raf = 0;

	const stopMotion = () => {
		window.clearTimeout(holdTimer);
		holdTimer = 0;
		if (raf) {
			window.cancelAnimationFrame(raf);
			raf = 0;
		}
	};

	const showPhrase = (index: number) => {
		phraseIndex = index;
		textEl.textContent = phrases[index] ?? phrases[0] ?? '';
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

		const nextIndex = (phraseIndex + 1) % phrases.length;
		const target = phrases[nextIndex] ?? phrases[0] ?? '';

		if (prefersReducedMotion()) {
			showPhrase(nextIndex);
			schedule();
			return;
		}

		const startedAt = performance.now();

		const tick = (now: number) => {
			if (currentRun !== runId) return;

			const progress = Math.min(1, (now - startedAt) / SCRAMBLE_MS);
			textEl.textContent = progress >= 1 ? target : scrambleFrame(target, progress);

			if (progress < 1) {
				raf = window.requestAnimationFrame(tick);
				return;
			}

			raf = 0;
			phraseIndex = nextIndex;
			schedule();
		};

		raf = window.requestAnimationFrame(tick);
	};

	return {
		start() {
			runId += 1;
			stopMotion();
			showPhrase(0);
			schedule();
		},
		reset() {
			runId += 1;
			stopMotion();
			showPhrase(0);
		},
	};
}

export function initHeroScrollScramble() {
	cleanupHeroScrollScramble?.();
	cleanupHeroScrollScramble = null;

	const hero = document.getElementById('hero-section');
	if (!hero) return;

	const labels = SCRAMBLE_LABELS.flatMap((label) => {
		const textEl = hero.querySelector<HTMLElement>(label.selector);
		return textEl ? [bindScrambleLabel(textEl, label.phrases)] : [];
	});

	if (labels.length === 0) return;

	const start = () => {
		labels.forEach((label) => label.start());
	};

	const reset = () => {
		labels.forEach((label) => label.reset());
	};

	document.addEventListener('hero-content-intro-complete', start);
	document.addEventListener('hero-content-intro-reset', reset);

	if (hero.classList.contains('is-hero-follow-complete')) {
		start();
	}

	cleanupHeroScrollScramble = () => {
		reset();
		document.removeEventListener('hero-content-intro-complete', start);
		document.removeEventListener('hero-content-intro-reset', reset);
	};
}
