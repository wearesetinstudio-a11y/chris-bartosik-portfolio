import { STICKERS_ENABLED } from './stickerFlags.ts';

const PHOTO_REVEAL_MS = 600;
const STICKER_STAGGER_MS = 140;
const STICKER_APPEAR_MS = 420;
const STICKER_SIZE_SHRINK_PX = 20;

type StickerId = 'framer' | 'figma' | 'invader' | 'affinity' | 'gold' | 'cube' | 'adobe' | 'webflow';

type StickerPose = {
	x: number;
	y: number;
	w: number;
	rotate: number;
};

type StickerState = {
	id: StickerId;
	el: HTMLElement;
	pageX: number;
	pageY: number;
	moved: boolean;
	grabbing: boolean;
	grabOffsetX: number;
	grabOffsetY: number;
	pointerId: number;
};

const DESKTOP_POSES: Record<StickerId, StickerPose> = {
	framer: { x: 0.02, y: 0.04, w: 0.18, rotate: -16 },
	figma: { x: 0.5, y: 0.05, w: 0.16, rotate: -10 },
	invader: { x: 0.52, y: 0.98, w: 0.28, rotate: -8 },
	affinity: { x: 0.96, y: 0.07, w: 0.2, rotate: 18 },
	gold: { x: -0.04, y: 0.48, w: 0.2, rotate: -26 },
	cube: { x: 1.04, y: 0.52, w: 0.2, rotate: 14 },
	adobe: { x: 0.03, y: 0.8, w: 0.2, rotate: -10 },
	webflow: { x: 0.95, y: 0.82, w: 0.24, rotate: 12 },
};

const MOBILE_POSES: Record<StickerId, StickerPose> = {
	framer: { x: 0.03, y: 0.03, w: 0.16, rotate: -14 },
	figma: { x: 0.5, y: 0.94, w: 0.15, rotate: 8 },
	invader: { x: 0.46, y: 0.08, w: 0.24, rotate: 4 },
	affinity: { x: 0.95, y: 0.06, w: 0.17, rotate: 16 },
	gold: { x: 0.05, y: 0.46, w: 0.18, rotate: -24 },
	cube: { x: 0.95, y: 0.52, w: 0.17, rotate: 12 },
	adobe: { x: 0.1, y: 0.84, w: 0.18, rotate: -8 },
	webflow: { x: 0.9, y: 0.78, w: 0.22, rotate: 10 },
};

const REVEAL_ORDER: StickerId[] = ['framer', 'figma', 'invader', 'affinity', 'gold', 'cube', 'adobe', 'webflow'];

let cleanupHeroStickers: (() => void) | null = null;
let stickerRunId = 0;

function isMobileHero() {
	return window.matchMedia('(max-width: 767px)').matches;
}

function prefersReducedMotion() {
	return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function wait(ms: number) {
	return new Promise<void>((resolve) => {
		window.setTimeout(resolve, ms);
	});
}

function getPortrait() {
	return document.querySelector<HTMLElement>('[data-hero-photo]');
}

function getPoses() {
	return isMobileHero() ? MOBILE_POSES : DESKTOP_POSES;
}

function pageScroll() {
	return {
		x: window.scrollX || document.documentElement.scrollLeft || 0,
		y: window.scrollY || document.documentElement.scrollTop || 0,
	};
}

function applyStickerTransform(state: StickerState) {
	state.el.style.setProperty('--sticker-x', `${state.pageX.toFixed(2)}px`);
	state.el.style.setProperty('--sticker-y', `${state.pageY.toFixed(2)}px`);
}

function placeFromPortrait(state: StickerState, portrait: HTMLElement) {
	const pose = getPoses()[state.id];
	const rect = portrait.getBoundingClientRect();
	const scroll = pageScroll();
	const sizeAdjust = state.id === 'figma' && !isMobileHero() ? 10 : 0;
	const width = Math.max(26, pose.w * rect.width - STICKER_SIZE_SHRINK_PX + sizeAdjust);

	state.el.style.width = `${width.toFixed(2)}px`;
	state.el.style.setProperty('--sticker-rotate', `${pose.rotate}deg`);
	state.pageX = rect.left + scroll.x + pose.x * rect.width;
	state.pageY = rect.top + scroll.y + pose.y * rect.height;
	applyStickerTransform(state);
}

function clampToPage(state: StickerState) {
	const width = state.el.offsetWidth || 48;
	const height = state.el.offsetHeight || 48;
	const maxX = Math.max(width / 2, document.documentElement.scrollWidth - width / 2);
	const maxY = Math.max(height / 2, document.documentElement.scrollHeight - height / 2);
	state.pageX = Math.min(maxX, Math.max(width / 2, state.pageX));
	state.pageY = Math.min(maxY, Math.max(height / 2, state.pageY));
}

function removeStickerLayers(except?: HTMLElement | null) {
	document.querySelectorAll<HTMLElement>('[data-hero-stickers]').forEach((node) => {
		if (node !== except) node.remove();
	});
}

function resolveStickerLayer(hero: HTMLElement) {
	const inHero = hero.querySelector<HTMLElement>('[data-hero-stickers]');
	const layers = [...document.querySelectorAll<HTMLElement>('[data-hero-stickers]')];
	const layer = inHero ?? layers.find((node) => node.parentElement === document.body) ?? layers[0] ?? null;
	removeStickerLayers(layer);
	return layer;
}

export function initHeroStickers() {
	const hero = document.getElementById('hero-section');

	cleanupHeroStickers?.();
	cleanupHeroStickers = null;

	if (!STICKERS_ENABLED || !hero) {
		removeStickerLayers();
		return;
	}

	const layer = resolveStickerLayer(hero);
	const portrait = getPortrait();
	if (!layer || !portrait) return;

	if (layer.parentElement !== document.body) {
		document.body.append(layer);
	}

	const states: StickerState[] = [...layer.querySelectorAll<HTMLElement>('[data-hero-sticker]')].flatMap((el) => {
		const id = el.dataset.heroSticker as StickerId | undefined;
		if (!id) return [];
		return [
			{
				id,
				el,
				pageX: 0,
				pageY: 0,
				moved: false,
				grabbing: false,
				grabOffsetX: 0,
				grabOffsetY: 0,
				pointerId: -1,
			},
		];
	});

	if (!states.length) return;

	states.forEach((state) => {
		state.el.classList.remove('is-grabbing', 'is-placed');
	});

	let revealStarted = false;

	function layoutStickers() {
		const currentPortrait = getPortrait();
		if (!currentPortrait) return;

		states.forEach((state) => {
			if (state.grabbing) {
				applyStickerTransform(state);
				return;
			}

			if (!state.moved) {
				placeFromPortrait(state, currentPortrait);
				return;
			}

			clampToPage(state);
			applyStickerTransform(state);
		});
	}

	function hideStickers() {
		stickerRunId += 1;
		revealStarted = false;
		layer.classList.add('is-resetting');
		states.forEach((state) => {
			state.moved = false;
			state.grabbing = false;
			state.el.classList.remove('is-visible', 'is-appearing', 'is-grabbing', 'is-placed');
		});
		layoutStickers();
		void layer.offsetWidth;
		layer.classList.remove('is-resetting');
	}

	async function revealStickers() {
		if (revealStarted) return;
		revealStarted = true;
		const runId = ++stickerRunId;

		layoutStickers();

		if (!prefersReducedMotion()) {
			await wait(PHOTO_REVEAL_MS);
			if (runId !== stickerRunId) return;
		}

		if (prefersReducedMotion()) {
			states.forEach((state) => state.el.classList.add('is-visible'));
			return;
		}

		for (const id of REVEAL_ORDER) {
			if (runId !== stickerRunId) return;
			const sticker = states.find((state) => state.id === id)?.el;
			if (!sticker) continue;
			sticker.classList.add('is-appearing', 'is-visible');
			window.setTimeout(() => {
				sticker.classList.remove('is-appearing');
			}, STICKER_APPEAR_MS);
			await wait(STICKER_STAGGER_MS);
		}
	}

	function onPhotoRevealed() {
		void revealStickers();
	}

	function onPhotoHidden() {
		hideStickers();
	}

	function onPointerDown(event: PointerEvent, state: StickerState) {
		if (!state.el.classList.contains('is-visible')) return;
		if (event.button !== 0 && event.pointerType === 'mouse') return;

		event.preventDefault();
		event.stopPropagation();

		const scroll = pageScroll();
		state.grabbing = true;
		state.moved = true;
		state.pointerId = event.pointerId;
		state.grabOffsetX = event.clientX + scroll.x - state.pageX;
		state.grabOffsetY = event.clientY + scroll.y - state.pageY;
		state.el.classList.add('is-grabbing');
		state.el.classList.remove('is-placed');
		state.el.style.zIndex = '3';
		states.forEach((other) => {
			if (other !== state) other.el.style.zIndex = '1';
		});
		state.el.setPointerCapture(event.pointerId);
	}

	function onPointerMove(event: PointerEvent, state: StickerState) {
		if (!state.grabbing || event.pointerId !== state.pointerId) return;

		event.preventDefault();
		const scroll = pageScroll();
		state.pageX = event.clientX + scroll.x - state.grabOffsetX;
		state.pageY = event.clientY + scroll.y - state.grabOffsetY;
		clampToPage(state);
		applyStickerTransform(state);
	}

	function endGrab(event: PointerEvent, state: StickerState) {
		if (!state.grabbing || event.pointerId !== state.pointerId) return;

		state.grabbing = false;
		state.pointerId = -1;
		state.el.classList.remove('is-grabbing', 'is-placed');
		if (state.el.hasPointerCapture(event.pointerId)) {
			state.el.releasePointerCapture(event.pointerId);
		}
		clampToPage(state);
		applyStickerTransform(state);
	}

	const pointerCleanups = states.map((state) => {
		const down = (event: PointerEvent) => onPointerDown(event, state);
		const move = (event: PointerEvent) => onPointerMove(event, state);
		const up = (event: PointerEvent) => endGrab(event, state);

		state.el.addEventListener('pointerdown', down);
		state.el.addEventListener('pointermove', move);
		state.el.addEventListener('pointerup', up);
		state.el.addEventListener('pointercancel', up);

		return () => {
			state.el.removeEventListener('pointerdown', down);
			state.el.removeEventListener('pointermove', move);
			state.el.removeEventListener('pointerup', up);
			state.el.removeEventListener('pointercancel', up);
		};
	});

	const resizeObserver =
		typeof ResizeObserver !== 'undefined' ? new ResizeObserver(layoutStickers) : null;
	resizeObserver?.observe(portrait);
	resizeObserver?.observe(document.documentElement);

	window.addEventListener('resize', layoutStickers);
	document.addEventListener('hero-photo-revealed', onPhotoRevealed);
	document.addEventListener('hero-photo-hidden', onPhotoHidden);
	document.addEventListener('hero-content-intro-reset', onPhotoHidden);

	layoutStickers();

	if (portrait.classList.contains('is-visible') || portrait.classList.contains('is-photo-visible')) {
		void revealStickers();
	}

	cleanupHeroStickers = () => {
		stickerRunId += 1;
		resizeObserver?.disconnect();
		window.removeEventListener('resize', layoutStickers);
		document.removeEventListener('hero-photo-revealed', onPhotoRevealed);
		document.removeEventListener('hero-photo-hidden', onPhotoHidden);
		document.removeEventListener('hero-content-intro-reset', onPhotoHidden);
		pointerCleanups.forEach((cleanup) => cleanup());
	};
}
