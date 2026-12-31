import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

type SmoothScrollWindow = Window &
	typeof globalThis & {
		__cbLenis?: Lenis;
		__cbSmoothScrollBound?: boolean;
	};

function smoothWindow() {
	return window as SmoothScrollWindow;
}

function prefersReducedMotion() {
	return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isScrollLocked() {
	const { documentElement: html, body } = document;
	if (!body) return false;
	if (html.classList.contains('intro-pending')) return true;
	if (body.classList.contains('mobile-nav-open')) return true;
	if (body.classList.contains('contact-modal-open')) return true;
	if (body.style.position === 'fixed') return true;
	return false;
}

export function getLenis() {
	return smoothWindow().__cbLenis ?? null;
}

export function stopSmoothScroll() {
	getLenis()?.stop();
}

export function startSmoothScroll() {
	getLenis()?.start();
}

export function scrollToImmediate(y: number) {
	const instance = getLenis();
	if (instance) {
		instance.scrollTo(y, { immediate: true, force: true });
		return;
	}
	window.scrollTo(0, y);
}

/** Glide to a pixel offset. Returns false when native scrolling is in use. */
export function smoothScrollTo(top: number) {
	const lenis = getLenis();
	if (!lenis || lenis.isStopped) return false;
	lenis.scrollTo(top, { force: true });
	return true;
}

function syncToNativeScroll(lenis: Lenis) {
	lenis.resize();
	const y = window.scrollY || document.documentElement.scrollTop || 0;
	lenis.scrollTo(y, { immediate: true, force: true });
}

function destroyLenis() {
	const lenis = getLenis();
	if (!lenis) return;
	lenis.destroy();
	delete smoothWindow().__cbLenis;
}

function createLenis() {
	const lenis = new Lenis({
		autoRaf: true,
		lerp: 0.05,
		smoothWheel: true,
		syncTouch: false,
		allowNestedScroll: true,
		stopInertiaOnNavigate: true,
		anchors: false,
		respectReducedMotion: true,
	});

	smoothWindow().__cbLenis = lenis;
	return lenis;
}

export function initSmoothScroll() {
	const navWindow = smoothWindow();
	if (navWindow.__cbSmoothScrollBound) return;
	navWindow.__cbSmoothScrollBound = true;

	const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
	let observedBody: HTMLElement | null = null;
	const observer = new MutationObserver(syncLock);

	function syncLock() {
		const lenis = getLenis();
		if (!lenis) return;

		if (isScrollLocked()) {
			if (!lenis.isStopped) lenis.stop();
			return;
		}

		if (!lenis.isStopped) return;
		lenis.start();
		syncToNativeScroll(lenis);
	}

	function observeLockTargets() {
		observer.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ['class'],
		});
		if (!document.body || document.body === observedBody) return;
		observer.observe(document.body, {
			attributes: true,
			attributeFilter: ['class', 'style'],
		});
		observedBody = document.body;
	}

	function syncMotionPreference() {
		if (prefersReducedMotion()) {
			destroyLenis();
			return;
		}

		const lenis = getLenis() ?? createLenis();
		observeLockTargets();
		syncToNativeScroll(lenis);
		syncLock();
	}

	observeLockTargets();
	syncMotionPreference();

	motionQuery.addEventListener('change', syncMotionPreference);

	window.addEventListener('intro-complete', () => {
		getLenis()?.resize();
	});

	document.addEventListener('astro:page-load', () => {
		observeLockTargets();
		const lenis = getLenis();
		if (!lenis) return;
		syncToNativeScroll(lenis);
		syncLock();
	});
}
