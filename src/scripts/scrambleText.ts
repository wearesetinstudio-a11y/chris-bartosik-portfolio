export const SCRAMBLE_MS = 980;

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function randomGlyph() {
	return GLYPHS[Math.floor(Math.random() * GLYPHS.length)] ?? 'A';
}

export function scrambleFrame(target: string, progress: number) {
	const settledCount = Math.floor(progress * target.length);
	let output = '';

	for (let i = 0; i < target.length; i += 1) {
		const char = target[i] ?? '';
		if (!/[A-Za-z]/.test(char)) {
			output += char;
			continue;
		}
		output += i < settledCount ? char.toUpperCase() : randomGlyph();
	}

	return output;
}

export function prefersReducedMotion() {
	return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Scramble letters into `target`. Returns a cancel function. */
export function playScramble(
	el: HTMLElement,
	target: string,
	onFrame?: () => void,
	durationMs = SCRAMBLE_MS,
) {
	if (prefersReducedMotion()) {
		el.textContent = target;
		onFrame?.();
		return () => {};
	}

	const startedAt = performance.now();
	let raf = 0;
	let cancelled = false;

	const tick = (now: number) => {
		if (cancelled) return;
		const progress = Math.min(1, (now - startedAt) / durationMs);
		el.textContent = progress >= 1 ? target : scrambleFrame(target, progress);
		onFrame?.();
		if (progress < 1) raf = window.requestAnimationFrame(tick);
		else raf = 0;
	};

	raf = window.requestAnimationFrame(tick);

	return () => {
		cancelled = true;
		if (raf) window.cancelAnimationFrame(raf);
		raf = 0;
	};
}
