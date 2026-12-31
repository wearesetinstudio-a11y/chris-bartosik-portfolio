import { onScrollFrame } from './scrollFrame.ts';

const CELL = 6;
const LIGHT = '#F6F4F4';
const DARK = '#151515';
const FLICKER_MS = 120;
const FLICKER_CELLS = 14;
const WAVES: ReadonlyArray<readonly [number, number]> = [
	[0.045, 0.07],
	[0.12, 0.04],
	[0.33, 0.02],
];

type SeamState = {
	cols: number;
	rows: number;
	width: number;
	height: number;
	dpr: number;
	flipWithin: Float32Array;
	dustWithin: Float32Array;
	levelWithin: Float32Array;
	solid: Uint8Array;
	phase: Uint8Array;
	drawn: Int16Array;
	step: number;
};

let cleanupPixelSeams: Array<() => void> = [];

function hash3(x: number, y: number, seed: number) {
	let n = Math.imul(x, 0x466f45d) ^ Math.imul(y, 0x127409f) ^ Math.imul(seed, 0x4f9ffb7);
	n = Math.imul((n = Math.imul(n ^ (n >>> 16), 0x85ebca6b)) ^ (n >>> 13), 0xc2b2ae35);
	return ((n ^ (n >>> 16)) >>> 0) / 0x100000000;
}

function smoothstep(t: number) {
	return t * t * (3 - 2 * t);
}

function valueNoise(x: number, y: number, seed: number) {
	const x0 = Math.floor(x);
	const y0 = Math.floor(y);
	const tx = smoothstep(x - x0);
	const ty = smoothstep(y - y0);
	const a = hash3(x0, y0, seed);
	const b = hash3(x0 + 1, y0, seed);
	const c = hash3(x0, y0 + 1, seed);
	const d = hash3(x0 + 1, y0 + 1, seed);
	const top = a + (b - a) * tx;
	return top + (c + (d - c) * tx - top) * ty;
}

function remap(edge0: number, edge1: number, value: number) {
	if (edge0 === edge1) return value < edge0 ? 0 : 1;
	const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
	return t * t * (3 - 2 * t);
}

function logReach(sample: number, threshold: number, scale: number) {
	return sample < threshold ? -scale * Math.log(sample / threshold) : -1;
}

function prefersReducedMotion() {
	return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function scrollProgress(el: HTMLElement) {
	const rect = el.getBoundingClientRect();
	const viewH = window.innerHeight || 1;
	const span = viewH + rect.height;
	if (span <= 0) return 0;
	return Math.max(0, Math.min(1, (viewH - rect.top) / span));
}

function coverStep(progress: number, rows: number) {
	return Math.round((0.5 - progress) * 0.26 * rows * 2);
}

function cleanupAllPixelSeams() {
	for (const cleanup of cleanupPixelSeams) cleanup();
	cleanupPixelSeams = [];
}

function initPixelSeamInstance(root: HTMLElement, canvas: HTMLCanvasElement) {
	const ctx = canvas.getContext('2d', { alpha: true, desynchronized: false });
	if (!ctx) return null;

	const light = root.dataset.pixelSeamLight || LIGHT;
	const invert = root.dataset.pixelSeamInvert === 'true';
	canvas.dataset.pixelSeamInit = 'true';

	let state: SeamState | null = null;
	let flickerTimer = 0;
	let resizeFrame = 0;
	let visible = false;
	const reduceMotion = prefersReducedMotion();

	function seedCell(seam: SeamState, col: number, row: number) {
		const i = row * seam.cols + col;
		const phase = seam.phase[i] ?? 0;
		const edgeDist = Math.min(row, seam.rows - 1 - row);
		const band = remap(0, 0.14 * seam.rows, edgeDist);
		const flipNoise = 0.86 * valueNoise(0.09 * col, 0.8 * row, 3) + 0.14 * hash3(col, row, 4 + phase);
		const dustNoise = 0.8 * valueNoise(0.2 * col, row, 6) + 0.2 * hash3(col, row, 7 + phase);
		const skipDust = hash3(col, row, 9 + phase) < 0.18;

		seam.flipWithin[i] = logReach(1 - flipNoise, 0.4 * band, 0.085 * seam.rows);
		seam.dustWithin[i] = skipDust ? -1 : logReach(dustNoise, 0.62 * band, 0.1 * seam.rows);
		seam.solid[i] = hash3(col, row, 8) < 0.82 ? 1 : 0;
	}

	function edgeAt(seam: SeamState, col: number) {
		let y = seam.rows * 0.5 + seam.step / 2;
		for (let i = 0; i < WAVES.length; i += 1) {
			const [freq, amp] = WAVES[i];
			const n = valueNoise(col * freq + 0.045 * seam.step * i, 0, 10 + i);
			y += (n - 0.5) * 2 * amp * seam.rows;
		}
		return Math.min(Math.max(y, 0.14 * seam.rows), 0.86 * seam.rows);
	}

	/**
	 * Packed cell:
	 * 0 light, 1 dark,
	 * 2 light + solid dust, 3 dark + solid hole.
	 */
	function cellKind(seam: SeamState, col: number, row: number, edge: number) {
		const i = row * seam.cols + col;
		const dist = Math.abs(row + 0.5 - edge);
		const inFlip = dist < (seam.flipWithin[i] ?? -1);
		const above = row + 0.5 < edge;
		const darkFromTop = inFlip ? above : !above;
		const dark = invert ? !darkFromTop : darkFromTop;
		const solidDust = !inFlip && dist < (seam.dustWithin[i] ?? -1) && dist < (seam.levelWithin[1] ?? -1);

		if (!dark) {
			if (inFlip && !seam.solid[i]) return 2;
			if (solidDust) return 2;
			return 0;
		}

		if (inFlip && !seam.solid[i]) return 3;
		if (solidDust) return 3;
		return 1;
	}

	function paintCell(seam: SeamState, col: number, row: number, kind: number) {
		const x = col * CELL;
		const y = row * CELL;
		const darkSide = kind === 1 || kind === 3;
		ctx.globalAlpha = 1;
		ctx.fillStyle = darkSide ? DARK : light;
		ctx.fillRect(x, y, CELL, CELL);

		if (kind < 2) return;

		ctx.fillStyle = darkSide ? light : DARK;
		ctx.fillRect(x, y, CELL, CELL);
	}

	function paintAll(seam: SeamState) {
		ctx.setTransform(seam.dpr, 0, 0, seam.dpr, 0, 0);
		ctx.imageSmoothingEnabled = false;
		ctx.fillStyle = invert ? DARK : light;
		ctx.fillRect(0, 0, seam.width, seam.height);

		for (let col = 0; col < seam.cols; col += 1) {
			const edge = edgeAt(seam, col);
			for (let row = 0; row < seam.rows; row += 1) {
				const kind = cellKind(seam, col, row, edge);
				seam.drawn[row * seam.cols + col] = kind;
				paintCell(seam, col, row, kind);
			}
		}
	}

	function syncStep() {
		if (!state) return;
		const next = coverStep(scrollProgress(root), state.rows);
		if (next === state.step) return;
		state.step = next;
		paintAll(state);
	}

	function rebuild() {
		const rect = root.getBoundingClientRect();
		const width = Math.max(1, Math.round(rect.width || root.clientWidth || window.innerWidth));
		const height = Math.max(
			CELL,
			Math.round(rect.height || root.clientHeight || parseFloat(getComputedStyle(root).height) || 280),
		);
		const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
		const cols = Math.max(1, Math.ceil(width / CELL));
		const rows = Math.max(1, Math.ceil(height / CELL));
		const count = cols * rows;

		canvas.width = Math.max(1, Math.round(width * dpr));
		canvas.height = Math.max(1, Math.round(height * dpr));
		canvas.style.width = `${width}px`;
		canvas.style.height = `${height}px`;

		const seam: SeamState = {
			cols,
			rows,
			width,
			height,
			dpr,
			flipWithin: new Float32Array(count),
			dustWithin: new Float32Array(count),
			levelWithin: Float32Array.from({ length: 4 }, (_, i) => {
				const t = (i + 0.5) / 4;
				return -0.1 * rows * Math.log(t ** 1.4285714285714286);
			}),
			solid: new Uint8Array(count),
			phase: new Uint8Array(count),
			drawn: new Int16Array(count),
			step: coverStep(scrollProgress(root), rows),
		};

		for (let row = 0; row < rows; row += 1) {
			for (let col = 0; col < cols; col += 1) {
				seedCell(seam, col, row);
			}
		}

		state = seam;
		paintAll(seam);
	}

	function flicker() {
		if (!state || reduceMotion || !visible) return;
		const progress = scrollProgress(root);
		if (progress <= 0 || progress >= 1) return;

		for (let n = 0; n < FLICKER_CELLS; n += 1) {
			const col = Math.floor(Math.random() * state.cols);
			const edge = edgeAt(state, col);
			const row = Math.round(edge + (Math.random() - 0.5) * state.rows * 0.4);
			if (row < 0 || row >= state.rows) continue;
			const i = row * state.cols + col;
			state.phase[i] = ((state.phase[i] ?? 0) + 1) % 251;
			seedCell(state, col, row);
			const kind = cellKind(state, col, row, edge);
			state.drawn[i] = kind;
			paintCell(state, col, row, kind);
		}
	}

	function startFlicker() {
		if (reduceMotion || flickerTimer) return;
		flickerTimer = window.setInterval(flicker, FLICKER_MS);
	}

	function stopFlicker() {
		if (!flickerTimer) return;
		window.clearInterval(flickerTimer);
		flickerTimer = 0;
	}

	function onResize() {
		if (resizeFrame) return;
		resizeFrame = window.requestAnimationFrame(() => {
			resizeFrame = 0;
			rebuild();
		});
	}

	rebuild();

	const unsubscribeScroll = onScrollFrame(syncStep);
	window.addEventListener('resize', onResize, { passive: true });

	const resizeObserver =
		typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
	resizeObserver?.observe(root);

	const observer = new IntersectionObserver(
		(entries) => {
			visible = entries.some((entry) => entry.isIntersecting);
			if (visible) {
				syncStep();
				startFlicker();
			} else {
				stopFlicker();
			}
		},
		{ threshold: 0, rootMargin: '80px 0px' },
	);
	observer.observe(root);

	return () => {
		stopFlicker();
		unsubscribeScroll();
		observer.disconnect();
		resizeObserver?.disconnect();
		window.removeEventListener('resize', onResize);
		if (resizeFrame) {
			window.cancelAnimationFrame(resizeFrame);
			resizeFrame = 0;
		}
		delete canvas.dataset.pixelSeamInit;
		state = null;
	};
}

export function initPixelSeam() {
	const roots = [...document.querySelectorAll<HTMLElement>('[data-pixel-seam]')];
	const canvases = roots
		.map((root) => root.querySelector<HTMLCanvasElement>('[data-pixel-seam-canvas]'))
		.filter((canvas): canvas is HTMLCanvasElement => canvas !== null);

	if (!roots.length || canvases.length !== roots.length) {
		cleanupAllPixelSeams();
		return;
	}

	if (canvases.every((canvas) => canvas.dataset.pixelSeamInit === 'true' && canvas.isConnected)) {
		return;
	}

	cleanupAllPixelSeams();

	for (let i = 0; i < roots.length; i += 1) {
		const cleanup = initPixelSeamInstance(roots[i], canvases[i]);
		if (cleanup) cleanupPixelSeams.push(cleanup);
	}
}
