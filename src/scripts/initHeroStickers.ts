import { STICKERS_ENABLED } from './stickerFlags.ts';
import { StickerPeelRenderer, type StickerPeelMode } from './stickerPeelMesh.ts';

const PHOTO_REVEAL_MS = 600;
const STICKER_STAGGER_MS = 140;
const STICKER_APPEAR_MS = 420;
const STICKER_SIZE_SHRINK_PX = 10;
const IDLE_PEEL_PERIOD_MS = 1600;
const IDLE_PEEL_MIN = 0.25;
const IDLE_PEEL_MAX = 0.52;
const HOVER_PEEL = 0.9;
const GRAB_PEEL = 1;
const PEEL_SETTLE = 0.012;
const HOVER_SMOOTH_TIME = 0.34;
const LEAVE_SMOOTH_TIME = 0.38;
const GRAB_SMOOTH_TIME = 0.18;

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
	img: HTMLImageElement;
	canvas: HTMLCanvasElement;
	pageX: number;
	pageY: number;
	moved: boolean;
	grabbing: boolean;
	hovering: boolean;
	grabOffsetX: number;
	grabOffsetY: number;
	pointerId: number;
	peel: number;
	peelTarget: number;
	peelVel: number;
	peelMode: StickerPeelMode;
	highlight: number;
	flatDrawn: boolean;
	tiltX: number;
	tiltY: number;
	tiltTargetX: number;
	tiltTargetY: number;
	lastPointerX: number;
	lastPointerY: number;
	lastPointerTime: number;
	meshed: boolean;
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

function canHoverPeel(event?: PointerEvent) {
	if (event && event.pointerType !== 'mouse' && event.pointerType !== 'pen') return false;
	return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

function figmaIdlePeel(now: number, startedAt: number) {
	const elapsed = Math.max(0, now - startedAt);
	const wave = 0.5 - 0.5 * Math.cos((elapsed / IDLE_PEEL_PERIOD_MS) * Math.PI * 2);
	return IDLE_PEEL_MIN + (IDLE_PEEL_MAX - IDLE_PEEL_MIN) * wave;
}

function wait(ms: number) {
	return new Promise<void>((resolve) => {
		window.setTimeout(resolve, ms);
	});
}

function waitForStickerImage(img: HTMLImageElement) {
	if (img.complete && img.naturalWidth > 0) return Promise.resolve();
	return img.decode().catch(() => {});
}

function clamp(value: number, min: number, max: number) {
	return Math.min(max, Math.max(min, value));
}

function damp(current: number, target: number, dt: number, stiffness: number) {
	return current + (target - current) * (1 - Math.exp(-dt * stiffness));
}

function smoothDamp(current: number, target: number, velocity: number, dtMs: number, smoothTime: number) {
	const dt = Math.max(0.001, dtMs / 1000);
	const time = Math.max(0.0001, smoothTime);
	const omega = 2 / time;
	const x = omega * dt;
	const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
	const change = current - target;
	const temp = (velocity + omega * change) * dt;
	const nextVel = (velocity - omega * temp) * exp;
	let next = target + (change + temp) * exp;

	if (target - current > 0 === next > target) {
		next = target;
		return { value: next, velocity: 0 };
	}

	return { value: next, velocity: nextVel };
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
	state.el.style.setProperty('--sticker-tilt-x', `${state.tiltX.toFixed(2)}deg`);
	state.el.style.setProperty('--sticker-tilt-y', `${state.tiltY.toFixed(2)}deg`);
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

function ensureStickerCanvas(el: HTMLElement) {
	let canvas = el.querySelector<HTMLCanvasElement>('.hero-sticker__mesh');
	if (!canvas) {
		canvas = document.createElement('canvas');
		canvas.className = 'hero-sticker__mesh';
		canvas.setAttribute('aria-hidden', 'true');
		el.append(canvas);
	}
	return canvas;
}

function stickerDisplaySize(state: StickerState) {
	return {
		width: Math.max(2, state.img.clientWidth || state.el.clientWidth || 48),
		height: Math.max(2, state.img.clientHeight || state.el.clientHeight || 48),
	};
}

function resetPeelState(state: StickerState) {
	state.peel = 0;
	state.peelTarget = 0;
	state.peelVel = 0;
	state.highlight = 0;
	state.flatDrawn = false;
	state.tiltX = 0;
	state.tiltY = 0;
	state.tiltTargetX = 0;
	state.tiltTargetY = 0;
	state.hovering = false;
	state.meshed = false;
	state.el.classList.remove('is-meshed', 'is-hovered');
	applyStickerTransform(state);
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
		const img = el.querySelector<HTMLImageElement>('img');
		if (!id || !img) return [];
		return [
			{
				id,
				el,
				img,
				canvas: ensureStickerCanvas(el),
				pageX: 0,
				pageY: 0,
				moved: false,
				grabbing: false,
				hovering: false,
				grabOffsetX: 0,
				grabOffsetY: 0,
				pointerId: -1,
				peel: 0,
				peelTarget: 0,
				peelVel: 0,
				peelMode: 'left',
				highlight: 0,
				flatDrawn: false,
				tiltX: 0,
				tiltY: 0,
				tiltTargetX: 0,
				tiltTargetY: 0,
				lastPointerX: 0,
				lastPointerY: 0,
				lastPointerTime: 0,
				meshed: false,
			},
		];
	});

	if (!states.length) return;

	states.forEach((state) => {
		state.el.classList.remove('is-grabbing', 'is-placed', 'is-meshed');
		resetPeelState(state);
	});

	const renderer = new StickerPeelRenderer();
	let revealStarted = false;
	let peelFrame = 0;
	let lastFrameTime = 0;
	let idleLoopActive = false;
	let idleStartedAt = 0;

	function figmaState() {
		return states.find((state) => state.id === 'figma') ?? null;
	}

	function restingPeelTarget(state: StickerState, now: number) {
		if (state.grabbing) return state.peelTarget;
		if (state.hovering) return HOVER_PEEL;
		const grabbingAny = states.some((other) => other.grabbing);
		if (
			idleLoopActive &&
			state.id === 'figma' &&
			state.el.classList.contains('is-visible') &&
			!grabbingAny
		) {
			return figmaIdlePeel(now, idleStartedAt);
		}
		return 0;
	}

	function restingPeelMode(_state: StickerState): StickerPeelMode {
		return 'left';
	}

	function anyPeelMotion() {
		if (idleLoopActive && !prefersReducedMotion()) {
			const figma = figmaState();
			if (figma?.el.classList.contains('is-visible')) return true;
		}
		return states.some(
			(state) =>
				state.grabbing ||
				state.hovering ||
				(state.meshed && !state.flatDrawn) ||
				state.peel > PEEL_SETTLE ||
				state.peelTarget > PEEL_SETTLE ||
				Math.abs(state.tiltX) > 0.04 ||
				Math.abs(state.tiltY) > 0.04 ||
				Math.abs(state.tiltTargetX) > 0.04 ||
				Math.abs(state.tiltTargetY) > 0.04,
		);
	}

	function stopPeelLoop() {
		if (peelFrame) {
			window.cancelAnimationFrame(peelFrame);
			peelFrame = 0;
		}
		lastFrameTime = 0;
	}

	function hideMesh(state: StickerState) {
		if (!state.meshed) return;
		state.meshed = false;
		state.flatDrawn = false;
		state.el.classList.remove('is-meshed');
	}

	function renderStickerMesh(state: StickerState) {
		if (prefersReducedMotion() || !state.img.complete) {
			hideMesh(state);
			return;
		}

		const { width, height } = stickerDisplaySize(state);
		const highlight = clamp(state.peel / Math.max(HOVER_PEEL, 0.001), 0, 1) * (state.grabbing ? 1 : 0.78);
		const drawn = renderer.render(state.canvas, {
			image: state.img,
			cssWidth: width,
			cssHeight: height,
			peel: state.peel,
			mode: state.peelMode,
			highlight,
		});

		if (!drawn) {
			hideMesh(state);
			return;
		}

		state.meshed = true;
		state.flatDrawn = state.peel <= PEEL_SETTLE;
		state.el.classList.add('is-meshed');
	}

	function tickPeel(now: number) {
		peelFrame = 0;
		const dt = lastFrameTime ? Math.min(48, now - lastFrameTime) : 16;
		lastFrameTime = now;

		const reduced = prefersReducedMotion();
		states.forEach((state) => {
			if (reduced) {
				resetPeelState(state);
				return;
			}

			state.peelMode = restingPeelMode(state);
			state.peelTarget = restingPeelTarget(state, now);
			const smoothTime = state.grabbing
				? GRAB_SMOOTH_TIME
				: state.peelTarget > state.peel
					? HOVER_SMOOTH_TIME
					: LEAVE_SMOOTH_TIME;
			const peeled = smoothDamp(state.peel, state.peelTarget, state.peelVel, dt, smoothTime);
			state.peel = peeled.value;
			state.peelVel = peeled.velocity;
			state.tiltX = damp(state.tiltX, state.tiltTargetX, dt, state.grabbing ? 0.02 : 0.014);
			state.tiltY = damp(state.tiltY, state.tiltTargetY, dt, state.grabbing ? 0.02 : 0.014);
			state.highlight = damp(state.highlight, state.grabbing || state.peelTarget > 0 ? 1 : 0, dt, 0.016);

			if (!state.grabbing) {
				state.tiltTargetX = damp(state.tiltTargetX, 0, dt, 0.01);
				state.tiltTargetY = damp(state.tiltTargetY, 0, dt, 0.01);
			}

			applyStickerTransform(state);

			const settled = state.peel <= PEEL_SETTLE && state.peelTarget <= PEEL_SETTLE;
			if (!settled) {
				state.flatDrawn = false;
				renderStickerMesh(state);
				return;
			}

			state.peel = 0;
			state.peelVel = 0;
			if (state.meshed && !state.flatDrawn) {
				renderStickerMesh(state);
			}
		});

		if (anyPeelMotion() && !reduced) {
			peelFrame = window.requestAnimationFrame(tickPeel);
			return;
		}

		lastFrameTime = 0;
		states.forEach((state) => {
			if (state.peel <= PEEL_SETTLE && state.peelTarget <= PEEL_SETTLE) {
				state.peel = 0;
				state.peelVel = 0;
			}
		});
	}

	function startPeelLoop() {
		if (prefersReducedMotion() || peelFrame) return;
		peelFrame = window.requestAnimationFrame(tickPeel);
	}

	function stopIdleLoop() {
		idleLoopActive = false;
	}

	function prepareStickerMesh(state: StickerState) {
		if (prefersReducedMotion() || !state.el.isConnected) return;
		if (!state.img.complete) {
			void waitForStickerImage(state.img).then(() => {
				if (state.el.isConnected) prepareStickerMesh(state);
			});
			return;
		}
		if (!state.img.naturalWidth) return;

		state.peelMode = 'left';
		if (state.meshed) return;

		if (state.hovering || state.grabbing || state.peel > PEEL_SETTLE || state.peelTarget > PEEL_SETTLE) {
			renderStickerMesh(state);
			return;
		}

		if (state.id === 'figma' && idleLoopActive) return;

		state.peel = 0;
		state.peelTarget = 0;
		renderStickerMesh(state);
	}

	function prepareAllStickerMeshes() {
		states.forEach((state) => prepareStickerMesh(state));
	}

	function startIdleLoop() {
		if (prefersReducedMotion()) return;
		prepareAllStickerMeshes();
		idleStartedAt = performance.now();
		idleLoopActive = true;
		startPeelLoop();
	}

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

		states.forEach((state) => {
			if (!state.meshed || state.grabbing || state.hovering) return;
			if (state.peel > PEEL_SETTLE || state.peelTarget > PEEL_SETTLE) return;
			state.flatDrawn = false;
			renderStickerMesh(state);
		});
	}

	function hideStickers() {
		stickerRunId += 1;
		revealStarted = false;
		stopIdleLoop();
		stopPeelLoop();
		layer.classList.add('is-resetting');
		states.forEach((state) => {
			state.moved = false;
			state.grabbing = false;
			state.hovering = false;
			state.el.classList.remove('is-visible', 'is-appearing', 'is-grabbing', 'is-placed', 'is-hovered');
			resetPeelState(state);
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
		await Promise.all(states.map((state) => waitForStickerImage(state.img)));
		if (runId !== stickerRunId) return;
		prepareAllStickerMeshes();

		if (!prefersReducedMotion()) {
			await wait(PHOTO_REVEAL_MS);
			if (runId !== stickerRunId) return;
		}

		if (prefersReducedMotion()) {
			states.forEach((state) => state.el.classList.add('is-visible'));
			return;
		}

		layoutStickers();
		prepareAllStickerMeshes();

		for (const id of REVEAL_ORDER) {
			if (runId !== stickerRunId) return;
			const sticker = states.find((state) => state.id === id)?.el;
			if (!sticker) continue;
			const revealed = states.find((state) => state.id === id);
			if (revealed) prepareStickerMesh(revealed);
			sticker.classList.add('is-appearing', 'is-visible');
			window.setTimeout(() => {
				sticker.classList.remove('is-appearing');
			}, STICKER_APPEAR_MS);
			await wait(STICKER_STAGGER_MS);
		}

		if (runId !== stickerRunId) return;
		startIdleLoop();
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
		state.lastPointerX = event.clientX;
		state.lastPointerY = event.clientY;
		state.lastPointerTime = performance.now();
		state.el.classList.add('is-grabbing');
		state.el.classList.remove('is-placed');
		state.el.style.zIndex = '3';
		states.forEach((other) => {
			if (other !== state) other.el.style.zIndex = '1';
		});
		state.el.setPointerCapture(event.pointerId);

		if (!prefersReducedMotion()) {
			state.peelMode = 'left';
			state.peelTarget = GRAB_PEEL;
			if (!state.meshed) prepareStickerMesh(state);
			startPeelLoop();
		}
	}

	function onPointerMove(event: PointerEvent, state: StickerState) {
		if (!state.grabbing || event.pointerId !== state.pointerId) return;

		event.preventDefault();
		const scroll = pageScroll();
		state.pageX = event.clientX + scroll.x - state.grabOffsetX;
		state.pageY = event.clientY + scroll.y - state.grabOffsetY;
		clampToPage(state);

		if (!prefersReducedMotion()) {
			const now = performance.now();
			const dt = Math.max(8, now - (state.lastPointerTime || now));
			const vx = ((event.clientX - state.lastPointerX) / dt) * 16.67;
			const vy = ((event.clientY - state.lastPointerY) / dt) * 16.67;
			const speed = Math.hypot(vx, vy);
			state.tiltTargetY = clamp(vx * 0.42, -15, 15);
			state.tiltTargetX = clamp(-vy * 0.34, -12, 12);
			state.peelTarget = clamp(GRAB_PEEL + speed * 0.004, GRAB_PEEL, 1);
			state.lastPointerX = event.clientX;
			state.lastPointerY = event.clientY;
			state.lastPointerTime = now;
			startPeelLoop();
		}

		applyStickerTransform(state);
	}

	function endGrab(event: PointerEvent, state: StickerState) {
		if (!state.grabbing || event.pointerId !== state.pointerId) return;

		state.grabbing = false;
		state.pointerId = -1;
		const stillOver =
			canHoverPeel(event) &&
			(state.el.matches(':hover') ||
				(() => {
					const hit = document.elementFromPoint(event.clientX, event.clientY);
					return hit instanceof Node && state.el.contains(hit);
				})());
		state.hovering = stillOver;
		state.el.classList.toggle('is-hovered', stillOver);
		state.peelTarget = stillOver ? HOVER_PEEL : 0;
		state.tiltTargetX = 0;
		state.tiltTargetY = 0;
		state.el.classList.remove('is-grabbing', 'is-placed');
		if (state.el.hasPointerCapture(event.pointerId)) {
			state.el.releasePointerCapture(event.pointerId);
		}
		clampToPage(state);
		applyStickerTransform(state);
		if (!prefersReducedMotion()) startPeelLoop();
		else resetPeelState(state);
	}

	function onPointerEnter(event: PointerEvent, state: StickerState) {
		if (!canHoverPeel(event) || !state.el.classList.contains('is-visible')) return;
		if (state.grabbing || prefersReducedMotion()) return;
		state.hovering = true;
		state.el.classList.add('is-hovered');
		state.peelMode = restingPeelMode(state);
		state.peelTarget = HOVER_PEEL;
		if (!state.meshed) prepareStickerMesh(state);
		startPeelLoop();
	}

	function onPointerLeave(event: PointerEvent, state: StickerState) {
		if (!canHoverPeel(event) || state.grabbing) return;
		state.hovering = false;
		state.el.classList.remove('is-hovered');
		state.peelTarget = restingPeelTarget(state, performance.now());
		if (!prefersReducedMotion()) startPeelLoop();
	}

	const pointerCleanups = states.map((state) => {
		const down = (event: PointerEvent) => onPointerDown(event, state);
		const move = (event: PointerEvent) => onPointerMove(event, state);
		const up = (event: PointerEvent) => endGrab(event, state);
		const enter = (event: PointerEvent) => onPointerEnter(event, state);
		const leave = (event: PointerEvent) => onPointerLeave(event, state);

		state.el.addEventListener('pointerdown', down);
		state.el.addEventListener('pointermove', move);
		state.el.addEventListener('pointerup', up);
		state.el.addEventListener('pointercancel', up);
		state.el.addEventListener('pointerenter', enter);
		state.el.addEventListener('pointerleave', leave);

		return () => {
			state.el.removeEventListener('pointerdown', down);
			state.el.removeEventListener('pointermove', move);
			state.el.removeEventListener('pointerup', up);
			state.el.removeEventListener('pointercancel', up);
			state.el.removeEventListener('pointerenter', enter);
			state.el.removeEventListener('pointerleave', leave);
		};
	});

	const resizeObserver =
		typeof ResizeObserver !== 'undefined' ? new ResizeObserver(layoutStickers) : null;
	resizeObserver?.observe(portrait);
	resizeObserver?.observe(document.documentElement);

	const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
	const onMotionChange = () => {
		if (!prefersReducedMotion()) {
			if (revealStarted) startIdleLoop();
			return;
		}
		stopIdleLoop();
		stopPeelLoop();
		states.forEach((state) => resetPeelState(state));
	};
	motionQuery.addEventListener('change', onMotionChange);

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
		stopIdleLoop();
		stopPeelLoop();
		renderer.destroy();
		resizeObserver?.disconnect();
		motionQuery.removeEventListener('change', onMotionChange);
		window.removeEventListener('resize', layoutStickers);
		document.removeEventListener('hero-photo-revealed', onPhotoRevealed);
		document.removeEventListener('hero-photo-hidden', onPhotoHidden);
		document.removeEventListener('hero-content-intro-reset', onPhotoHidden);
		pointerCleanups.forEach((cleanup) => cleanup());
		states.forEach((state) => resetPeelState(state));
	};
}
