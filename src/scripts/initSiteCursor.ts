import { playScramble } from './scrambleText.ts';

export function initSiteCursor() {
	const cursor = document.getElementById('site-cursor');
	if (!cursor) return;

	const finePointer = window.matchMedia('(pointer: fine)').matches;
	if (!finePointer) {
		document.documentElement.classList.remove('has-site-cursor');
		return;
	}

	document.documentElement.classList.add('has-site-cursor');

	if (cursor.dataset.cursorInit === 'true') return;
	cursor.dataset.cursorInit = 'true';

	let glow = cursor.querySelector<HTMLElement>('.site-cursor__glow');
	if (!glow) {
		glow = document.createElement('span');
		glow.className = 'site-cursor__glow';
		cursor.prepend(glow);
	}

	if (!cursor.querySelector('.site-cursor__dot')) {
		const dot = document.createElement('img');
		dot.className = 'site-cursor__dot';
		dot.src = '/icons/Cursor.svg';
		dot.alt = '';
		dot.width = 18;
		dot.height = 18;
		dot.draggable = false;
		cursor.append(dot);
	}

	let label = document.getElementById('site-cursor-label');
	if (!label) {
		label = document.createElement('div');
		label.id = 'site-cursor-label';
		label.className = 'site-cursor-label';
		label.setAttribute('aria-hidden', 'true');
		const text = document.createElement('span');
		text.className = 'site-cursor-label__text';
		label.append(text);
		document.body.append(label);
	}

	let labelText = label.querySelector<HTMLElement>('.site-cursor-label__text');
	if (!labelText) {
		labelText = document.createElement('span');
		labelText.className = 'site-cursor-label__text';
		label.append(labelText);
	}

	let x = -100;
	let y = -100;
	let lastX = x;
	let lastY = y;
	let vx = 0;
	let vy = 0;
	let glowAngle = 0;
	let motion = 0;
	let stretch = 0;
	let tip = 50;
	let hasAngle = false;
	let visible = false;
	let hoveringInteractive = false;
	let rafId = 0;
	let labelX = -100;
	let labelY = -100;
	let labelVisible = false;
	let currentLabel = '';
	let cancelLabelScramble: (() => void) | null = null;

	const LABEL_OFFSET_X = 24;
	const LABEL_OFFSET_Y = 8;
	const LABEL_LAG = 0.14;
	const LABEL_MARGIN = 12;

	const INTERACTIVE_SELECTOR = [
		'a[href]',
		'button:not([disabled])',
		'[role="button"]:not([aria-disabled="true"])',
		'input:not([disabled])',
		'select:not([disabled])',
		'textarea:not([disabled])',
		'summary',
		'label[for]',
		'.work-with-us-button',
		'[data-cursor-hover]',
	].join(',');

	function isInteractiveTarget(target: EventTarget | null) {
		if (!(target instanceof Element)) return false;
		const hit = target.closest(INTERACTIVE_SELECTOR);
		if (!hit) return false;
		if (hit instanceof HTMLElement && hit.getAttribute('aria-disabled') === 'true') return false;
		return true;
	}

	function lerp(a: number, b: number, t: number) {
		return a + (b - a) * t;
	}

	function lerpAngle(a: number, b: number, t: number) {
		let diff = b - a;
		while (diff > Math.PI) diff -= Math.PI * 2;
		while (diff < -Math.PI) diff += Math.PI * 2;
		return a + diff * t;
	}

	function easeOutCubic(t: number) {
		return 1 - (1 - t) ** 3;
	}

	function getCursorLabel(px: number, py: number) {
		const grabbing = document.querySelector<HTMLElement>('.hero-sticker.is-grabbing[data-cursor-label]');
		const grabbingLabel = grabbing?.dataset.cursorLabel?.trim();
		if (grabbingLabel) return grabbingLabel;

		const hit = document.elementFromPoint(px, py);
		const sticker = hit instanceof Element ? hit.closest<HTMLElement>('.hero-sticker[data-cursor-label]') : null;
		const stickerLabel = sticker?.dataset.cursorLabel?.trim();
		if (stickerLabel) return stickerLabel;

		const zones = document.querySelectorAll<HTMLElement>('[data-cursor-label]');
		let bestLabel = '';
		let bestArea = Infinity;
		for (const zone of zones) {
			if (zone.classList.contains('hero-sticker')) continue;
			const text = zone.dataset.cursorLabel?.trim();
			if (!text) continue;
			if (Number(getComputedStyle(zone).opacity) === 0) continue;
			const rect = zone.getBoundingClientRect();
			if (px < rect.left || px > rect.right || py < rect.top || py > rect.bottom) continue;
			const area = rect.width * rect.height;
			if (area < bestArea) {
				bestArea = area;
				bestLabel = text;
			}
		}
		return bestLabel;
	}

	function clamp(value: number, min: number, max: number) {
		return Math.min(max, Math.max(min, value));
	}

	function getLabelTarget() {
		const width = label.offsetWidth || 0;
		const height = label.offsetHeight || 0;
		const targetX = clamp(
			x + LABEL_OFFSET_X,
			LABEL_MARGIN,
			Math.max(LABEL_MARGIN, window.innerWidth - width - LABEL_MARGIN),
		);
		const targetY = clamp(
			y + LABEL_OFFSET_Y,
			LABEL_MARGIN + height / 2,
			Math.max(LABEL_MARGIN + height / 2, window.innerHeight - height / 2 - LABEL_MARGIN),
		);
		return { x: targetX, y: targetY };
	}

	function renderLabel() {
		const nextLabel = visible ? getCursorLabel(x, y) : '';
		const shouldShow = Boolean(nextLabel);

		if (nextLabel && nextLabel !== currentLabel) {
			currentLabel = nextLabel;
			cancelLabelScramble?.();
			cancelLabelScramble = playScramble(labelText, nextLabel, schedule, 490);
		}

		if (!shouldShow && currentLabel) {
			currentLabel = '';
			cancelLabelScramble?.();
			cancelLabelScramble = null;
		}

		const target = getLabelTarget();

		if (shouldShow && !labelVisible) {
			labelX = target.x;
			labelY = target.y;
		}

		labelVisible = shouldShow;
		label.classList.toggle('is-visible', labelVisible);

		if (labelVisible) {
			labelX = lerp(labelX, target.x, LABEL_LAG);
			labelY = lerp(labelY, target.y, LABEL_LAG);
			label.style.transform = `translate3d(${labelX.toFixed(2)}px, ${labelY.toFixed(2)}px, 0) translateY(-50%)`;
		}
	}

	function render() {
		const dx = x - lastX;
		const dy = y - lastY;
		lastX = x;
		lastY = y;
		vx += (dx - vx) * 0.14;
		vy += (dy - vy) * 0.14;
		vx *= 0.9;
		vy *= 0.9;

		const speed = Math.hypot(vx, vy);
		const targetMotion = Math.min(1, Math.max(0, (speed - 0.22) / 3.2));
		const motionEase = targetMotion > motion ? 0.12 : 0.055;
		motion = lerp(motion, targetMotion, motionEase);

		const targetStretch = Math.min(1, Math.max(0, (speed - 0.18) / 4.2));
		const stretchEase = targetStretch > stretch ? 0.14 : 0.06;
		stretch = lerp(stretch, targetStretch, stretchEase);

		if (speed > 0.12 || motion > 0.05) {
			const targetAngle = Math.atan2(vy, vx);
			const turnRate = lerp(0.16, 0.05, Math.min(1, speed / 4));
			glowAngle = hasAngle ? lerpAngle(glowAngle, targetAngle, turnRate) : targetAngle;
			hasAngle = true;
		}

		const m = easeOutCubic(motion);
		const s = easeOutCubic(stretch);
		const tipTarget = lerp(50, 100, m);
		tip = lerp(tip, tipTarget, tipTarget > tip ? 0.14 : 0.07);

		const width = lerp(72, 96, s);
		const height = lerp(72, 18, m);
		const originX = tip;
		const tx = -tip;
		const gx = tip;
		const length = lerp(1, 0.78 + Math.min(1.35, speed * 0.07), s);
		const glowAlpha = lerp(0.55, 0.82, s);

		cursor.classList.toggle('is-visible', visible);
		cursor.classList.toggle('is-hover', hoveringInteractive && visible);
		cursor.style.transform = `translate3d(${x}px, ${y}px, 0)`;
		glow.style.width = `${width.toFixed(1)}px`;
		glow.style.height = `${height.toFixed(1)}px`;
		glow.style.opacity = glowAlpha.toFixed(3);
		glow.style.transformOrigin = `${originX.toFixed(1)}% 50%`;
		glow.style.setProperty('--gx', `${gx.toFixed(1)}%`);
		glow.style.transform = `translate(${tx.toFixed(1)}%, -50%) rotate(${glowAngle}rad) scale(${length.toFixed(3)}, 1)`;

		renderLabel();
	}

	function tick() {
		render();
		const labelTarget = getLabelTarget();
		const labelLagging =
			labelVisible &&
			(Math.abs(labelTarget.x - labelX) > 0.35 || Math.abs(labelTarget.y - labelY) > 0.35);
		if (visible && (Math.hypot(vx, vy) > 0.02 || motion > 0.008 || stretch > 0.008 || labelLagging)) {
			rafId = window.requestAnimationFrame(tick);
			return;
		}
		rafId = 0;
	}

	function schedule() {
		if (!rafId) rafId = window.requestAnimationFrame(tick);
	}

	function syncPointer(event: PointerEvent) {
		if (event.pointerType === 'touch') return;
		x = event.clientX;
		y = event.clientY;
		visible = true;
		hoveringInteractive = isInteractiveTarget(event.target);
		schedule();
	}

	window.addEventListener('pointermove', syncPointer, { passive: true });
	window.addEventListener('pointerdown', syncPointer, { passive: true });
	window.addEventListener('pointerup', syncPointer, { passive: true });

	window.addEventListener('scroll', schedule, { passive: true });
	window.addEventListener('resize', schedule, { passive: true });
	window.addEventListener('site-cursor-refresh', schedule);

	document.documentElement.addEventListener('mouseleave', () => {
		visible = false;
		hoveringInteractive = false;
		schedule();
	});

	document.documentElement.addEventListener('mouseenter', () => {
		visible = true;
		schedule();
	});
}
