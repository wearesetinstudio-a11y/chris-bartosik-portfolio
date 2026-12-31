const CELL = 10;
const RADIUS = 80;
const FADE_START = 0.38;
const OPACITY_NEAR = 0.88;
const BLUR_PX = 12;
const OBJECT_POS_X = 0.5;
const OBJECT_POS_Y = 0.18;
const TOUCH_CANCEL_PX = 12;
const TOUCH_RELEASE_MS = 420;

function clamp01(value: number) {
	return Math.min(1, Math.max(0, value));
}

function smoothstep(t: number) {
	const x = clamp01(t);
	return x * x * (3 - 2 * x);
}

let cleanupHeroPortraitPixel: (() => void) | null = null;

function coverDraw(
	ctx: CanvasRenderingContext2D,
	img: CanvasImageSource,
	imgW: number,
	imgH: number,
	boxW: number,
	boxH: number,
) {
	const imgRatio = imgW / imgH;
	const boxRatio = boxW / boxH;
	let dw: number;
	let dh: number;

	if (imgRatio > boxRatio) {
		dh = boxH;
		dw = boxH * imgRatio;
	} else {
		dw = boxW;
		dh = boxW / imgRatio;
	}

	const dx = (boxW - dw) * OBJECT_POS_X;
	const dy = (boxH - dh) * OBJECT_POS_Y;
	ctx.drawImage(img, dx, dy, dw, dh);
}

function sampleAverage(
	data: Uint8ClampedArray,
	width: number,
	height: number,
	x: number,
	y: number,
	size: number,
) {
	const x0 = Math.max(0, Math.floor(x));
	const y0 = Math.max(0, Math.floor(y));
	const x1 = Math.min(width, Math.ceil(x + size));
	const y1 = Math.min(height, Math.ceil(y + size));
	let r = 0;
	let g = 0;
	let b = 0;
	let count = 0;

	for (let py = y0; py < y1; py += 1) {
		for (let px = x0; px < x1; px += 1) {
			const i = (py * width + px) * 4;
			r += data[i] ?? 0;
			g += data[i + 1] ?? 0;
			b += data[i + 2] ?? 0;
			count += 1;
		}
	}

	if (!count) return { r: 0, g: 0, b: 0 };
	return {
		r: Math.round(r / count),
		g: Math.round(g / count),
		b: Math.round(b / count),
	};
}

export function initHeroPortraitPixel() {
	const portrait = document.querySelector<HTMLElement>('[data-hero-photo]');
	const img = portrait?.querySelector<HTMLImageElement>('img') ?? null;

	if (!portrait || !img) {
		cleanupHeroPortraitPixel?.();
		cleanupHeroPortraitPixel = null;
		return;
	}

	if (portrait.dataset.portraitPixelInit === 'true' && portrait.isConnected) return;

	cleanupHeroPortraitPixel?.();
	cleanupHeroPortraitPixel = null;

	let canvas = portrait.querySelector<HTMLCanvasElement>(':scope > .hero-portrait__pixel');
	if (!canvas) {
		canvas = document.createElement('canvas');
		canvas.className = 'hero-portrait__pixel';
		canvas.setAttribute('aria-hidden', 'true');
		portrait.append(canvas);
	}

	const ctx = canvas.getContext('2d', { alpha: true });
	if (!ctx) return;

	portrait.dataset.portraitPixelInit = 'true';

	const source = document.createElement('canvas');
	const sourceCtx = source.getContext('2d', { alpha: false, willReadFrequently: true });
	const blurred = document.createElement('canvas');
	const blurredCtx = blurred.getContext('2d', { alpha: false });
	if (!sourceCtx || !blurredCtx) return;

	let cssW = 0;
	let cssH = 0;
	let dpr = 1;
	let sourceData: Uint8ClampedArray | null = null;
	let pointerX = -9999;
	let pointerY = -9999;
	let hovering = false;
	let raf = 0;
	let sourcesReady = false;
	let touchPointerId: number | null = null;
	let touchStartX = 0;
	let touchStartY = 0;
	let touchReleaseTimer = 0;

	function rebuildSources() {
		const rect = portrait.getBoundingClientRect();
		cssW = Math.max(1, Math.round(rect.width));
		cssH = Math.max(1, Math.round(rect.height));
		dpr = Math.min(window.devicePixelRatio || 1, 2);

		canvas.width = Math.round(cssW * dpr);
		canvas.height = Math.round(cssH * dpr);
		canvas.style.width = `${cssW}px`;
		canvas.style.height = `${cssH}px`;

		source.width = cssW;
		source.height = cssH;
		blurred.width = cssW;
		blurred.height = cssH;

		sourceCtx.setTransform(1, 0, 0, 1, 0, 0);
		sourceCtx.fillStyle = '#e7e4e0';
		sourceCtx.fillRect(0, 0, cssW, cssH);

		if (img.complete && img.naturalWidth > 0) {
			coverDraw(sourceCtx, img, img.naturalWidth, img.naturalHeight, cssW, cssH);
			sourceData = sourceCtx.getImageData(0, 0, cssW, cssH).data;
			sourcesReady = true;
		} else {
			sourceData = null;
			sourcesReady = false;
		}

		blurredCtx.setTransform(1, 0, 0, 1, 0, 0);
		blurredCtx.filter = `blur(${BLUR_PX}px)`;
		blurredCtx.drawImage(source, 0, 0);
		blurredCtx.filter = 'none';
	}

	function paint() {
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, cssW, cssH);
		if (!hovering || !sourcesReady || !sourceData) return;

		const reach = RADIUS + CELL;
		const col0 = Math.max(0, Math.floor((pointerX - reach) / CELL));
		const row0 = Math.max(0, Math.floor((pointerY - reach) / CELL));
		const col1 = Math.min(Math.ceil(cssW / CELL) - 1, Math.floor((pointerX + reach) / CELL));
		const row1 = Math.min(Math.ceil(cssH / CELL) - 1, Math.floor((pointerY + reach) / CELL));
		const fadeFrom = RADIUS * FADE_START;

		for (let row = row0; row <= row1; row += 1) {
			for (let col = col0; col <= col1; col += 1) {
				const x = col * CELL;
				const y = row * CELL;
				const cx = x + CELL * 0.5;
				const cy = y + CELL * 0.5;
				const dist = Math.hypot(cx - pointerX, cy - pointerY);
				if (dist > RADIUS) continue;

				const fade = dist <= fadeFrom ? 0 : (dist - fadeFrom) / (RADIUS - fadeFrom);
				const opacity = OPACITY_NEAR * (1 - smoothstep(fade));
				if (opacity < 0.02) continue;
				const color = sampleAverage(sourceData, cssW, cssH, x, y, CELL);

				ctx.save();
				ctx.beginPath();
				ctx.rect(x, y, CELL, CELL);
				ctx.clip();
				ctx.globalAlpha = opacity;
				ctx.drawImage(blurred, 0, 0);
				ctx.restore();

				ctx.globalAlpha = opacity;
				ctx.fillStyle = `rgb(${color.r} ${color.g} ${color.b})`;
				ctx.fillRect(x, y, CELL, CELL);
			}
		}

		ctx.globalAlpha = 1;
	}

	function requestPaint() {
		if (raf) return;
		raf = window.requestAnimationFrame(() => {
			raf = 0;
			paint();
		});
	}

	function setPointer(event: PointerEvent) {
		const rect = portrait.getBoundingClientRect();
		pointerX = event.clientX - rect.left;
		pointerY = event.clientY - rect.top;
	}

	function clearTouchRelease() {
		if (!touchReleaseTimer) return;
		window.clearTimeout(touchReleaseTimer);
		touchReleaseTimer = 0;
	}

	function hideEffect() {
		hovering = false;
		pointerX = -9999;
		pointerY = -9999;
		requestPaint();
	}

	function onEnter(event: PointerEvent) {
		if (event.pointerType !== 'mouse') return;
		hovering = true;
		setPointer(event);
		requestPaint();
	}

	function onMove(event: PointerEvent) {
		if (event.pointerType === 'mouse') {
			if (!hovering) hovering = true;
			setPointer(event);
			requestPaint();
			return;
		}

		if (event.pointerId !== touchPointerId) return;
		const dx = event.clientX - touchStartX;
		const dy = event.clientY - touchStartY;
		if (Math.hypot(dx, dy) > TOUCH_CANCEL_PX && Math.abs(dy) >= Math.abs(dx)) {
			touchPointerId = null;
			clearTouchRelease();
			hideEffect();
			return;
		}

		setPointer(event);
		requestPaint();
	}

	function onLeave(event: PointerEvent) {
		if (event.pointerType !== 'mouse') return;
		hideEffect();
	}

	function onPointerDown(event: PointerEvent) {
		if (event.pointerType === 'mouse') return;
		clearTouchRelease();
		touchPointerId = event.pointerId;
		touchStartX = event.clientX;
		touchStartY = event.clientY;
		hovering = true;
		setPointer(event);
		try {
			portrait.setPointerCapture(event.pointerId);
		} catch {
			// Capture is optional; window pointerup still clears the tap.
		}
		requestPaint();
	}

	function onPointerUp(event: PointerEvent) {
		if (event.pointerType === 'mouse') return;
		if (touchPointerId === null || event.pointerId !== touchPointerId) return;
		touchPointerId = null;
		clearTouchRelease();
		touchReleaseTimer = window.setTimeout(() => {
			touchReleaseTimer = 0;
			hideEffect();
		}, TOUCH_RELEASE_MS);
	}

	function onImageReady() {
		rebuildSources();
		requestPaint();
	}

	function onResize() {
		rebuildSources();
		requestPaint();
	}

	rebuildSources();
	if (!img.complete) {
		img.addEventListener('load', onImageReady, { once: true });
	}

	portrait.addEventListener('pointerenter', onEnter);
	portrait.addEventListener('pointermove', onMove, { passive: true });
	portrait.addEventListener('pointerleave', onLeave);
	portrait.addEventListener('pointerdown', onPointerDown, { passive: true });
	portrait.addEventListener('pointerup', onPointerUp);
	portrait.addEventListener('pointercancel', onPointerUp);
	window.addEventListener('pointerup', onPointerUp);
	window.addEventListener('pointercancel', onPointerUp);

	const resizeObserver =
		typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
	resizeObserver?.observe(portrait);
	window.addEventListener('resize', onResize, { passive: true });

	cleanupHeroPortraitPixel = () => {
		if (raf) window.cancelAnimationFrame(raf);
		raf = 0;
		clearTouchRelease();
		img.removeEventListener('load', onImageReady);
		portrait.removeEventListener('pointerenter', onEnter);
		portrait.removeEventListener('pointermove', onMove);
		portrait.removeEventListener('pointerleave', onLeave);
		portrait.removeEventListener('pointerdown', onPointerDown);
		portrait.removeEventListener('pointerup', onPointerUp);
		portrait.removeEventListener('pointercancel', onPointerUp);
		window.removeEventListener('pointerup', onPointerUp);
		window.removeEventListener('pointercancel', onPointerUp);
		resizeObserver?.disconnect();
		window.removeEventListener('resize', onResize);
		delete portrait.dataset.portraitPixelInit;
	};
}
