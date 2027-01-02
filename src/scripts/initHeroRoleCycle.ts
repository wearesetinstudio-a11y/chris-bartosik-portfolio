/** Keep in sync with --hero-text-duration in HeroSection.astro */
const ROLE_SWAP_MS = 450;
/** Same gap as the headline intro lines */
const ROLE_STAGGER_MS = 180;
const ROLE_HOLD_MS = 3000;

const ROLE_SETS = [
	{
		a: 'product',
		b: 'designer',
		line1: 'I turn complex problems',
		line2: 'into converting solutions.',
	},
	{
		a: 'creative',
		b: 'director',
		line1: 'I align brand systems',
		line2: 'with business goals.',
	},
	{
		a: 'ux/ui',
		b: 'designer',
		line1: 'I simplify dense flows',
		line2: 'into clear interfaces.',
	},
	{
		a: 'no-code',
		b: 'developer',
		line1: 'I ship fast builds',
		line2: 'that hold up in traffic.',
	},
	{
		a: 'motion',
		b: 'designer',
		line1: 'I use subtle motion',
		line2: 'to guide user focus.',
	},
	{
		a: 'ai-code',
		b: 'engineer',
		line1: 'I turn AI workflows',
		line2: 'into production code.',
	},
] as const;

let cleanupHeroRoleCycle: (() => void) | null = null;

function wait(ms: number) {
	return new Promise<void>((resolve) => {
		window.setTimeout(resolve, ms);
	});
}

function prefersReducedMotion() {
	return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getRoleWords(hero: HTMLElement) {
	return {
		a: hero.querySelector<HTMLElement>('[data-hero-role-word="a"]'),
		b: hero.querySelector<HTMLElement>('[data-hero-role-word="b"]'),
	};
}

function getTaglineLines(hero: HTMLElement) {
	return {
		line1: hero.querySelector<HTMLElement>('[data-hero-tagline-text="1"]'),
		line2: hero.querySelector<HTMLElement>('[data-hero-tagline-text="2"]'),
	};
}

function setRoleText(hero: HTMLElement, index: number) {
	const words = getRoleWords(hero);
	const tagline = getTaglineLines(hero);
	const set = ROLE_SETS[index];
	if (words.a) words.a.textContent = set.a;
	if (words.b) words.b.textContent = set.b;
	if (tagline.line1) tagline.line1.textContent = set.line1;
	if (tagline.line2) tagline.line2.textContent = set.line2;
}

function clearRoleMotion(hero: HTMLElement) {
	const words = getRoleWords(hero);
	const tagline = getTaglineLines(hero);
	words.a?.classList.remove('is-role-out', 'is-role-in');
	words.b?.classList.remove('is-role-out', 'is-role-in');
	tagline.line1?.classList.remove('is-role-out', 'is-role-in');
	tagline.line2?.classList.remove('is-role-out', 'is-role-in');
}

export function initHeroRoleCycle() {
	cleanupHeroRoleCycle?.();
	cleanupHeroRoleCycle = null;

	const hero = document.getElementById('hero-section');
	if (!hero) return;

	let runId = 0;
	let index = 0;
	let timer = 0;

	const stop = () => {
		runId += 1;
		window.clearTimeout(timer);
		timer = 0;
		clearRoleMotion(hero);
	};

	const schedule = () => {
		window.clearTimeout(timer);
		const currentRun = runId;
		timer = window.setTimeout(() => {
			void advance(currentRun);
		}, ROLE_HOLD_MS);
	};

	const swapWord = async (word: HTMLElement, nextText: string, currentRun: number) => {
		word.classList.add('is-role-out');
		await wait(ROLE_SWAP_MS);
		if (currentRun !== runId) return;

		word.textContent = nextText;
		word.classList.remove('is-role-out');
		word.classList.add('is-role-in');
		void word.offsetWidth;
		word.classList.remove('is-role-in');
		await wait(ROLE_SWAP_MS);
	};

	const advance = async (currentRun: number) => {
		if (currentRun !== runId) return;

		const nextIndex = (index + 1) % ROLE_SETS.length;
		const words = getRoleWords(hero);
		const tagline = getTaglineLines(hero);
		const nextSet = ROLE_SETS[nextIndex];
		if (!words.a || !words.b) return;

		if (prefersReducedMotion()) {
			index = nextIndex;
			setRoleText(hero, index);
			schedule();
			return;
		}

		const swaps: Promise<void>[] = [
			swapWord(words.a, nextSet.a, currentRun),
		];
		if (tagline.line1) swaps.push(swapWord(tagline.line1, nextSet.line1, currentRun));
		await wait(ROLE_STAGGER_MS);
		if (currentRun !== runId) return;

		swaps.push(swapWord(words.b, nextSet.b, currentRun));
		if (tagline.line2) swaps.push(swapWord(tagline.line2, nextSet.line2, currentRun));
		await Promise.all(swaps);
		if (currentRun !== runId) return;

		index = nextIndex;
		schedule();
	};

	const start = () => {
		stop();
		index = 0;
		setRoleText(hero, index);
		schedule();
	};

	const onIntroComplete = () => {
		start();
	};

	const onIntroReset = () => {
		stop();
		index = 0;
		setRoleText(hero, index);
	};

	const onI18nApplied = () => {
		setRoleText(hero, index);
	};

	document.addEventListener('hero-content-intro-complete', onIntroComplete);
	document.addEventListener('hero-content-intro-reset', onIntroReset);
	document.addEventListener('i18n-applied', onI18nApplied);

	if (hero.classList.contains('is-hero-follow-complete')) {
		start();
	}

	cleanupHeroRoleCycle = () => {
		stop();
		document.removeEventListener('hero-content-intro-complete', onIntroComplete);
		document.removeEventListener('hero-content-intro-reset', onIntroReset);
		document.removeEventListener('i18n-applied', onI18nApplied);
	};
}
