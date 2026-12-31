export const LOGO_SHAKE_MAX_PX = 3;
export const LOGO_SHAKE_MAX_ROT = 3.5;
export const LOGO_SHAKE_REF_SIZE = 40;

export function resetLogoShake(tiles: HTMLElement[]) {
	for (const tile of tiles) {
		tile.style.transform = '';
	}
}

export function applyLogoShake(tiles: HTMLElement[], intensity: number) {
	if (intensity <= 0.001) {
		resetLogoShake(tiles);
		return;
	}

	for (const tile of tiles) {
		const size = tile.getBoundingClientRect().width || LOGO_SHAKE_REF_SIZE;
		const scale = size / LOGO_SHAKE_REF_SIZE;
		const x = (Math.random() * 2 - 1) * LOGO_SHAKE_MAX_PX * intensity * scale;
		const y = (Math.random() * 2 - 1) * LOGO_SHAKE_MAX_PX * intensity * scale;
		const r = (Math.random() * 2 - 1) * LOGO_SHAKE_MAX_ROT * intensity;
		tile.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) rotate(${r.toFixed(2)}deg)`;
	}
}
