const LERP = 0.1;
const INFLUENCE = 2.6;

type HoloLogoState = {
	root: HTMLElement;
	stage: HTMLElement;
	gradient: SVGLinearGradientElement | null;
	pink: SVGRadialGradientElement | null;
	blue: SVGRadialGradientElement | null;
	specular: SVGLinearGradientElement | null;
	band: SVGLinearGradientElement | null;
	sheen: SVGRadialGradientElement | null;
	hotStop: SVGStopElement | null;
	pinkStop: SVGStopElement | null;
	blueStop: SVGStopElement | null;
	currentX: number;
	currentY: number;
	targetX: number;
	targetY: number;
	aimX: number;
	aimY: number;
	hover: number;
	targetHover: number;
};

let cleanupHoloLogo: (() => void) | null = null;

function prefersReducedMotion() {
	return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isMobileViewport() {
	return window.matchMedia('(max-width: 767px)').matches;
}

function readScrollY() {
	return window.scrollY || document.documentElement.scrollTop || 0;
}

function clamp(value: number, min: number, max: number) {
	return Math.min(max, Math.max(min, value));
}

function collectLogos(): HoloLogoState[] {
	return Array.from(document.querySelectorAll<HTMLElement>('[data-holo-logo]')).map((root) => ({
		root,
		stage: root.querySelector<HTMLElement>('[data-holo-stage]') ?? root,
		gradient: root.querySelector<SVGLinearGradientElement>('[data-holo-gradient]'),
		pink: root.querySelector<SVGRadialGradientElement>('[data-holo-pink]'),
		blue: root.querySelector<SVGRadialGradientElement>('[data-holo-blue]'),
		specular: root.querySelector<SVGLinearGradientElement>('[data-holo-specular]'),
		band: root.querySelector<SVGLinearGradientElement>('[data-holo-band]'),
		sheen: root.querySelector<SVGRadialGradientElement>('[data-holo-sheen]'),
		hotStop: root.querySelector<SVGStopElement>('[data-holo-hot]'),
		pinkStop: root.querySelector<SVGStopElement>('[data-holo-pink-stop]'),
		blueStop: root.querySelector<SVGStopElement>('[data-holo-blue-stop]'),
		currentX: 0,
		currentY: 0,
		targetX: 0,
		targetY: 0,
		aimX: 0,
		aimY: 0,
		hover: 0,
		targetHover: 0,
	}));
}

function setLinearMotion(gradient: SVGLinearGradientElement | null, y: number) {
	if (!gradient) return;

	const ty = y * 28;
	gradient.setAttribute('gradientTransform', `translate(0 ${ty.toFixed(2)})`);
}

function setRadialPocket(
	gradient: SVGRadialGradientElement | null,
	cx: number,
	cy: number,
	radius: number,
) {
	if (!gradient) return;

	gradient.setAttribute('cx', `${cx.toFixed(2)}%`);
	gradient.setAttribute('cy', `${cy.toFixed(2)}%`);
	gradient.setAttribute('fx', `${cx.toFixed(2)}%`);
	gradient.setAttribute('fy', `${(cy - 4).toFixed(2)}%`);
	gradient.setAttribute('r', `${radius.toFixed(2)}%`);
}

function applyLogo(logo: HoloLogoState, x: number, y: number, hover: number, idle: number) {
	const posY = 42 + y * 28;

	logo.root.style.setProperty('--mouse-x', x.toFixed(4));
	logo.root.style.setProperty('--mouse-y', y.toFixed(4));
	logo.root.style.setProperty('--holo-angle', '0deg');
	logo.root.style.setProperty('--holo-pos-x', '50%');
	logo.root.style.setProperty('--holo-pos-y', `${posY.toFixed(2)}%`);
	logo.root.style.setProperty('--holo-hover', hover.toFixed(3));

	setLinearMotion(logo.gradient, y);
	setLinearMotion(logo.specular, y);
	setLinearMotion(logo.band, y);

	setRadialPocket(logo.pink, 34, 26 + y * 18, 40 + hover * 6);
	setRadialPocket(logo.blue, 70, 76 + y * 14, 44 + hover * 5);
	setRadialPocket(logo.sheen, 50, 36 + y * 24, 34 + hover * 8);

	if (logo.hotStop) {
		logo.hotStop.setAttribute('offset', `${clamp(0.5 + y * 0.1 + idle * 0.02, 0.34, 0.66).toFixed(3)}`);
	}
	if (logo.pinkStop) {
		logo.pinkStop.setAttribute('offset', `${clamp(0.14 + idle * 0.015, 0.06, 0.26).toFixed(3)}`);
	}
	if (logo.blueStop) {
		logo.blueStop.setAttribute('offset', `${clamp(0.74 + y * 0.06 - idle * 0.015, 0.62, 0.86).toFixed(3)}`);
	}
}

export function initHoloLogo() {
	cleanupHoloLogo?.();
	cleanupHoloLogo = null;

	const logos = collectLogos();
	if (!logos.length) return;

	if (prefersReducedMotion()) {
		logos.forEach((logo) => {
			logo.root.dataset.holoStatic = 'true';
			applyLogo(logo, 0, 0, 0, 0);
		});
		return;
	}

	let pointerX = 0;
	let pointerY = 0;
	let lastPointerY = 0;
	let lastScrollY = readScrollY();
	let velocityY = 0;
	let hasPointer = false;
	let lastTime = 0;
	let drift = 0;
	let rafId = 0;
	let running = true;
	let scrollAimY = 0;

	const onPointerMove = (event: PointerEvent) => {
		pointerX = event.clientX;
		pointerY = event.clientY;
		if (!hasPointer) {
			lastPointerY = pointerY;
		}
		hasPointer = true;
	};

	const onPointerLeave = () => {
		hasPointer = false;
		if (!isMobileViewport()) velocityY = 0;
	};

	const tick = (now: number) => {
		if (!running) return;

		const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 0.016;
		lastTime = now;

		const mobile = isMobileViewport();

		if (mobile) {
			const scrollY = readScrollY();
			const rawVY = (scrollY - lastScrollY) / Math.max(dt, 0.001);
			lastScrollY = scrollY;
			velocityY += (rawVY - velocityY) * 0.2;
			if (Math.abs(velocityY) > 24) scrollAimY = Math.sign(velocityY);
		} else if (hasPointer) {
			const rawVY = (pointerY - lastPointerY) / Math.max(dt, 0.001);
			lastPointerY = pointerY;
			velocityY += (rawVY - velocityY) * 0.2;
		} else {
			velocityY *= 0.9;
		}

		const speed = Math.abs(velocityY);
		drift += dt * (0.9 + Math.min(speed / 800, 1.6));
		const wave = Math.sin(drift);
		const moving = (mobile || hasPointer) && speed > (mobile ? 24 : 36);

		logos.forEach((logo) => {
			if (!logo.root.isConnected) return;

			if (mobile) {
				logo.aimX = 0;
				logo.aimY = scrollAimY;
				logo.targetHover = moving ? clamp(speed / 900, 0.25, 1) : 0;
			} else if (hasPointer) {
				const rect = logo.root.getBoundingClientRect();
				const halfW = Math.max(rect.width / 2, 1);
				const halfH = Math.max(rect.height / 2, 1);
				const nx = (pointerX - (rect.left + halfW)) / halfW;
				const ny = (pointerY - (rect.top + halfH)) / halfH;
				const distance = Math.hypot(nx, ny) || 1;
				const reach = clamp(Math.abs(ny) / 1.8, 0.42, 1);

				logo.aimX = clamp(nx, -1, 1);
				logo.aimY = Math.sign(ny || 1) * reach;
				logo.targetHover = distance <= INFLUENCE ? 1 - Math.max(0, distance - 1) / (INFLUENCE - 1) : 0;
			} else {
				logo.targetHover = 0;
			}

			const travelY = moving ? Math.sign(velocityY) : logo.aimY;

			logo.targetX = logo.aimX;
			logo.targetY = clamp(logo.aimY * 0.74 + travelY * wave * 0.24, -1, 1);

			logo.currentX += (logo.targetX - logo.currentX) * LERP;
			logo.currentY += (logo.targetY - logo.currentY) * LERP;
			logo.hover += (logo.targetHover - logo.hover) * LERP;

			applyLogo(logo, logo.currentX, logo.currentY, logo.hover, wave * 0.45);
		});

		rafId = window.requestAnimationFrame(tick);
	};

	window.addEventListener('pointermove', onPointerMove, { passive: true });
	window.addEventListener('pointerdown', onPointerMove, { passive: true });
	document.addEventListener('pointerleave', onPointerLeave);
	window.addEventListener('blur', onPointerLeave);

	rafId = window.requestAnimationFrame(tick);

	cleanupHoloLogo = () => {
		running = false;
		if (rafId) window.cancelAnimationFrame(rafId);
		window.removeEventListener('pointermove', onPointerMove);
		window.removeEventListener('pointerdown', onPointerMove);
		document.removeEventListener('pointerleave', onPointerLeave);
		window.removeEventListener('blur', onPointerLeave);
	};
}
