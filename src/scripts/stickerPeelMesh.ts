const GRID = 36;
const VERT_FLOATS = 9;
const MAX_DPR = 2;
const TEXTURE_SCALE = 2;

export type StickerPeelMode = 'left' | 'corner';

export type StickerPeelDraw = {
	image: CanvasImageSource;
	cssWidth: number;
	cssHeight: number;
	peel: number;
	mode: StickerPeelMode;
	highlight: number;
};

type MeshVertex = {
	x: number;
	y: number;
	z: number;
	u: number;
	v: number;
	nx: number;
	ny: number;
	nz: number;
	curl: number;
};

type Raster = {
	canvas: HTMLCanvasElement;
	width: number;
	height: number;
};

const VERT_SRC = `
attribute vec3 aPos;
attribute vec2 aUv;
attribute vec3 aNormal;
attribute float aCurl;
uniform vec2 uSize;
varying vec2 vUv;
varying vec3 vNormal;
varying float vCurl;
void main() {
	vUv = aUv;
	vNormal = aNormal;
	vCurl = aCurl;
	vec2 clip = vec2((aPos.x / uSize.x) * 2.0 - 1.0, 1.0 - (aPos.y / uSize.y) * 2.0);
	float depth = clamp(-aPos.z * 0.012, -0.9, 0.9);
	gl_Position = vec4(clip, depth, 1.0);
}
`;

const FRAG_SRC = `
precision mediump float;
uniform sampler2D uTex;
uniform vec3 uLightDir;
uniform float uHighlight;
varying vec2 vUv;
varying vec3 vNormal;
varying float vCurl;
void main() {
	vec4 tex = texture2D(uTex, vUv);
	if (tex.a < 0.02) discard;

	vec3 normal = normalize(vNormal);
	bool underside = !gl_FrontFacing;
	vec3 lightDir = normalize(uLightDir);
	vec3 viewDir = vec3(0.0, 0.0, 1.0);
	vec3 litNormal = underside ? normalize(-normal) : normal;
	if (litNormal.z < 0.0) litNormal = -litNormal;

	float curl = clamp(vCurl, 0.0, 1.0);
	float crease = smoothstep(0.02, 0.10, curl) * (1.0 - smoothstep(0.16, 0.34, curl));
	float crest = pow(1.0 - abs(normal.z), 1.35) * smoothstep(0.08, 0.28, curl);
	vec3 halfDir = normalize(lightDir + viewDir);
	float spec = pow(max(dot(litNormal, halfDir), 0.0), 48.0) * (0.10 + 0.16 * uHighlight) * max(crest, curl * 0.35);
	float rim = crest * (0.22 + 0.18 * uHighlight);

	vec3 rgb = tex.rgb;
	if (underside) {
		float ndotl = max(dot(litNormal, lightDir), 0.0);
		vec3 foil = vec3(0.84, 0.86, 0.89);
		vec3 paper = vec3(0.93, 0.92, 0.88);
		vec3 backing = mix(paper, foil, 0.55 + 0.25 * curl);
		float undersideShade = 0.74 + 0.26 * ndotl - 0.10 * curl;
		rgb = mix(backing, tex.rgb, 0.08) * undersideShade;
		rgb += vec3(spec * 0.7 + rim * 0.55);
	} else {
		float curveShade = 1.0 - curl * 0.08;
		rgb *= curveShade;
		rgb *= 1.0 - crease * 0.22;
		rgb += vec3(spec + rim);
	}

	rgb = min(rgb, vec3(1.0));
	gl_FragColor = vec4(rgb * tex.a, tex.a);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, source: string) {
	const shader = gl.createShader(type);
	if (!shader) return null;
	gl.shaderSource(shader, source);
	gl.compileShader(shader);
	if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
		gl.deleteShader(shader);
		return null;
	}
	return shader;
}

function createProgram(gl: WebGLRenderingContext) {
	const vert = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
	const frag = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
	if (!vert || !frag) return null;
	const program = gl.createProgram();
	if (!program) return null;
	gl.attachShader(program, vert);
	gl.attachShader(program, frag);
	gl.linkProgram(program);
	gl.deleteShader(vert);
	gl.deleteShader(frag);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		gl.deleteProgram(program);
		return null;
	}
	return program;
}

function clamp(value: number, min: number, max: number) {
	return Math.min(max, Math.max(min, value));
}

function lerp(a: number, b: number, t: number) {
	return a + (b - a) * t;
}

function padForSize(width: number, height: number) {
	return Math.ceil(Math.max(width, height) * 0.82 + 26);
}

function smoothstep(value: number) {
	const t = clamp(value, 0, 1);
	return t * t * (3 - 2 * t);
}

function deformPoint(
	x: number,
	y: number,
	width: number,
	height: number,
	peel: number,
	mode: StickerPeelMode,
): { x: number; y: number; z: number; nx: number; ny: number; nz: number; curl: number } {
	const amount = clamp(peel, 0, 1);
	if (amount <= 0.001) {
		return { x, y, z: 0, nx: 0, ny: 0, nz: 1, curl: 0 };
	}

	const minSide = Math.min(width, height);
	const maxTheta = mode === 'left' ? Math.PI * 1.62 : Math.PI * 1.42;
	const eased = lerp(amount, smoothstep(amount), 0.35);
	const thetaTarget = lerp(0.18, maxTheta, eased);

	let dirX = 1;
	let dirY = 0;
	let along = x;
	let fold = 0;

	if (mode === 'left') {
		fold = width * lerp(0.02, 0.8, eased);
		along = x;
	} else {
		const cornerX = width;
		const cornerY = height;
		const len = Math.hypot(width, height) || 1;
		dirX = -width / len;
		dirY = -height / len;
		along = (x - cornerX) * dirX + (y - cornerY) * dirY;
		fold = Math.hypot(width, height) * lerp(0.02, 0.62, eased);
	}

	const radius = clamp(fold / Math.max(thetaTarget, 0.001), minSide * 0.12, minSide * 0.28);

	if (along >= fold || fold <= 0.4) {
		return { x, y, z: 0, nx: 0, ny: 0, nz: 1, curl: 0 };
	}

	const dist = fold - along;
	const theta = Math.min(maxTheta, dist / radius);
	const curledAlong = fold - radius * Math.sin(theta);
	const nextX = x + dirX * (curledAlong - along);
	const nextY = y + dirY * (curledAlong - along);
	const z = radius * (1 - Math.cos(theta));
	const nx = -dirX * Math.sin(theta);
	const ny = -dirY * Math.sin(theta);
	const nz = Math.cos(theta);

	return { x: nextX, y: nextY, z, nx, ny, nz, curl: clamp(theta / maxTheta, 0, 1) };
}

function projectPoint(
	x: number,
	y: number,
	z: number,
	centerX: number,
	centerY: number,
	focal: number,
) {
	const depth = Math.max(focal * 0.35, focal - z);
	const scale = focal / depth;
	return {
		x: centerX + (x - centerX) * scale,
		y: centerY + (y - centerY) * scale,
	};
}

function buildMesh(width: number, height: number, pad: number, peel: number, mode: StickerPeelMode) {
	const cols = GRID;
	const rows = GRID;
	const verts: MeshVertex[] = [];
	const centerX = pad + width * 0.5;
	const centerY = pad + height * 0.5;
	const focal = Math.max(width, height) * 3.8;

	for (let row = 0; row <= rows; row += 1) {
		const v = row / rows;
		const localY = v * height;
		for (let col = 0; col <= cols; col += 1) {
			const u = col / cols;
			const localX = u * width;
			const deformed = deformPoint(localX, localY, width, height, peel, mode);
			const projected = projectPoint(
				pad + deformed.x,
				pad + deformed.y,
				deformed.z,
				centerX,
				centerY,
				focal,
			);
			verts.push({
				x: projected.x,
				y: projected.y,
				z: deformed.z,
				u,
				v,
				nx: deformed.nx,
				ny: deformed.ny,
				nz: deformed.nz,
				curl: deformed.curl,
			});
		}
	}

	return verts;
}

function packVertices(verts: MeshVertex[]) {
	const data = new Float32Array(verts.length * VERT_FLOATS);
	verts.forEach((vert, index) => {
		const offset = index * VERT_FLOATS;
		data[offset] = vert.x;
		data[offset + 1] = vert.y;
		data[offset + 2] = vert.z;
		data[offset + 3] = vert.u;
		data[offset + 4] = vert.v;
		data[offset + 5] = vert.nx;
		data[offset + 6] = vert.ny;
		data[offset + 7] = vert.nz;
		data[offset + 8] = vert.curl;
	});
	return data;
}

function buildIndices() {
	const cols = GRID;
	const rows = GRID;
	const indices = new Uint16Array(cols * rows * 6);
	let cursor = 0;
	for (let row = 0; row < rows; row += 1) {
		for (let col = 0; col < cols; col += 1) {
			const i = row * (cols + 1) + col;
			indices[cursor] = i;
			indices[cursor + 1] = i + cols + 1;
			indices[cursor + 2] = i + 1;
			indices[cursor + 3] = i + 1;
			indices[cursor + 4] = i + cols + 1;
			indices[cursor + 5] = i + cols + 2;
			cursor += 6;
		}
	}
	return indices;
}

function rasterizeSticker(image: CanvasImageSource, cssWidth: number, cssHeight: number): Raster | null {
	const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
	const width = Math.max(2, Math.round(cssWidth * dpr * TEXTURE_SCALE));
	const height = Math.max(2, Math.round(cssHeight * dpr * TEXTURE_SCALE));
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d', { alpha: true, colorSpace: 'srgb' } as CanvasRenderingContext2DSettings);
	if (!ctx) return null;
	ctx.clearRect(0, 0, width, height);
	ctx.imageSmoothingEnabled = true;
	ctx.imageSmoothingQuality = 'high';
	try {
		ctx.drawImage(image, 0, 0, width, height);
	} catch {
		return null;
	}

	const sample = ctx.getImageData(0, 0, width, height).data;
	let opaque = 0;
	for (let i = 3; i < sample.length; i += 16) {
		if (sample[i] > 12) {
			opaque += 1;
			if (opaque > 8) break;
		}
	}
	if (opaque <= 8) return null;

	return { canvas, width, height };
}

function affineFromTriangles(
	s0x: number,
	s0y: number,
	s1x: number,
	s1y: number,
	s2x: number,
	s2y: number,
	d0x: number,
	d0y: number,
	d1x: number,
	d1y: number,
	d2x: number,
	d2y: number,
) {
	const denom = s0x * (s1y - s2y) + s1x * (s2y - s0y) + s2x * (s0y - s1y);
	if (Math.abs(denom) < 0.0001) return null;
	const a = (d0x * (s1y - s2y) + d1x * (s2y - s0y) + d2x * (s0y - s1y)) / denom;
	const b = (d0y * (s1y - s2y) + d1y * (s2y - s0y) + d2y * (s0y - s1y)) / denom;
	const c = (d0x * (s2x - s1x) + d1x * (s0x - s2x) + d2x * (s1x - s0x)) / denom;
	const d = (d0y * (s2x - s1x) + d1y * (s0x - s2x) + d2y * (s1x - s0x)) / denom;
	const e = (d0x * (s1x * s2y - s2x * s1y) + d1x * (s2x * s0y - s0x * s2y) + d2x * (s0x * s1y - s1x * s0y)) / denom;
	const f = (d0y * (s1x * s2y - s2x * s1y) + d1y * (s2x * s0y - s0x * s2y) + d2y * (s0x * s1y - s1x * s0y)) / denom;
	return { a, b, c, d, e, f };
}

function drawCanvasMesh(
	ctx: CanvasRenderingContext2D,
	raster: Raster,
	verts: MeshVertex[],
	indices: Uint16Array,
	highlight: number,
) {
	for (let i = 0; i < indices.length; i += 3) {
		const a = verts[indices[i]];
		const b = verts[indices[i + 1]];
		const c = verts[indices[i + 2]];
		if (!a || !b || !c) continue;

		const matrix = affineFromTriangles(
			a.u * raster.width,
			a.v * raster.height,
			b.u * raster.width,
			b.v * raster.height,
			c.u * raster.width,
			c.v * raster.height,
			a.x,
			a.y,
			b.x,
			b.y,
			c.x,
			c.y,
		);
		if (!matrix) continue;

		ctx.save();
		ctx.beginPath();
		ctx.moveTo(a.x, a.y);
		ctx.lineTo(b.x, b.y);
		ctx.lineTo(c.x, c.y);
		ctx.closePath();
		ctx.clip();
		ctx.setTransform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
		ctx.drawImage(raster.canvas, 0, 0);
		const light = clamp((a.nz + b.nz + c.nz) / 3, -1, 1);
		const curl = (a.curl + b.curl + c.curl) / 3;
		if (light < 0.08 && curl > 0.42) {
			ctx.globalCompositeOperation = 'source-atop';
			ctx.fillStyle = 'rgba(214, 220, 226, 0.90)';
			ctx.fillRect(0, 0, raster.width, raster.height);
		} else if (curl > 0.04) {
			ctx.globalCompositeOperation = 'source-atop';
			if (curl < 0.28) {
				ctx.fillStyle = `rgba(21, 21, 21, ${(0.16 * (1 - curl / 0.28)).toFixed(3)})`;
				ctx.fillRect(0, 0, raster.width, raster.height);
			}
			if (Math.abs(light) < 0.45) {
				ctx.fillStyle = `rgba(255, 255, 255, ${(0.18 * highlight).toFixed(3)})`;
				ctx.fillRect(0, 0, raster.width, raster.height);
			}
		}
		ctx.restore();
	}
}

export class StickerPeelRenderer {
	private glCanvas: HTMLCanvasElement;
	private gl: WebGLRenderingContext | null;
	private program: WebGLProgram | null = null;
	private buffer: WebGLBuffer | null = null;
	private indexBuffer: WebGLBuffer | null = null;
	private indices = buildIndices();
	private texture: WebGLTexture | null = null;
	private textureRaster: Raster | null = null;
	private attribPos = -1;
	private attribUv = -1;
	private attribNormal = -1;
	private attribCurl = -1;
	private uniformSize: WebGLUniformLocation | null = null;
	private uniformTex: WebGLUniformLocation | null = null;
	private uniformLight: WebGLUniformLocation | null = null;
	private uniformHighlight: WebGLUniformLocation | null = null;
	private rasterCache = new WeakMap<CanvasImageSource, { key: string; raster: Raster }>();
	private fallback = false;

	constructor() {
		this.glCanvas = document.createElement('canvas');
		const gl = this.glCanvas.getContext('webgl', {
			alpha: true,
			antialias: true,
			premultipliedAlpha: true,
			preserveDrawingBuffer: true,
		});
		this.gl = gl;
		if (!gl) {
			this.fallback = true;
			return;
		}

		this.program = createProgram(gl);
		if (!this.program) {
			this.fallback = true;
			this.gl = null;
			return;
		}

		this.buffer = gl.createBuffer();
		this.indexBuffer = gl.createBuffer();
		this.texture = gl.createTexture();
		this.attribPos = gl.getAttribLocation(this.program, 'aPos');
		this.attribUv = gl.getAttribLocation(this.program, 'aUv');
		this.attribNormal = gl.getAttribLocation(this.program, 'aNormal');
		this.attribCurl = gl.getAttribLocation(this.program, 'aCurl');
		this.uniformSize = gl.getUniformLocation(this.program, 'uSize');
		this.uniformTex = gl.getUniformLocation(this.program, 'uTex');
		this.uniformLight = gl.getUniformLocation(this.program, 'uLightDir');
		this.uniformHighlight = gl.getUniformLocation(this.program, 'uHighlight');

		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
		gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.indices, gl.STATIC_DRAW);
		this.applyGlState();
	}

	get usesFallback() {
		return this.fallback;
	}

	canvasPad(cssWidth: number, cssHeight: number) {
		return padForSize(cssWidth, cssHeight);
	}

	private getRaster(image: CanvasImageSource, cssWidth: number, cssHeight: number) {
		const key = `${cssWidth.toFixed(2)}x${cssHeight.toFixed(2)}@${Math.min(window.devicePixelRatio || 1, MAX_DPR)}`;
		const cached = this.rasterCache.get(image);
		if (cached && cached.key === key) return cached.raster;
		const raster = rasterizeSticker(image, cssWidth, cssHeight);
		if (!raster) return null;
		this.rasterCache.set(image, { key, raster });
		this.textureRaster = null;
		return raster;
	}

	private applyGlState() {
		const gl = this.gl;
		if (!gl) return;
		gl.enable(gl.CULL_FACE);
		gl.cullFace(gl.BACK);
		gl.frontFace(gl.CCW);
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		gl.enable(gl.DEPTH_TEST);
		gl.depthFunc(gl.LEQUAL);
		gl.clearColor(0, 0, 0, 0);
		gl.depthMask(true);
	}

	private uploadTexture(raster: Raster) {
		const gl = this.gl;
		if (!gl || !this.texture) return;
		if (this.textureRaster === raster) return;
		gl.bindTexture(gl.TEXTURE_2D, this.texture);
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, raster.canvas);
		this.textureRaster = raster;
	}

	private drawGlMesh(verts: MeshVertex[], highlight: number, face: 'front' | 'back') {
		const gl = this.gl;
		if (!gl || !this.program || !this.buffer) return;
		gl.enable(gl.CULL_FACE);
		gl.cullFace(face === 'front' ? gl.BACK : gl.FRONT);
		gl.useProgram(this.program);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
		gl.bufferData(gl.ARRAY_BUFFER, packVertices(verts), gl.DYNAMIC_DRAW);

		const stride = VERT_FLOATS * 4;
		gl.enableVertexAttribArray(this.attribPos);
		gl.vertexAttribPointer(this.attribPos, 3, gl.FLOAT, false, stride, 0);
		gl.enableVertexAttribArray(this.attribUv);
		gl.vertexAttribPointer(this.attribUv, 2, gl.FLOAT, false, stride, 12);
		gl.enableVertexAttribArray(this.attribNormal);
		gl.vertexAttribPointer(this.attribNormal, 3, gl.FLOAT, false, stride, 20);
		gl.enableVertexAttribArray(this.attribCurl);
		gl.vertexAttribPointer(this.attribCurl, 1, gl.FLOAT, false, stride, 32);

		gl.uniform1i(this.uniformTex, 0);
		gl.uniform3f(this.uniformLight, -0.38, -0.62, 0.68);
		gl.uniform1f(this.uniformHighlight, highlight);

		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
		gl.drawElements(gl.TRIANGLES, this.indices.length, gl.UNSIGNED_SHORT, 0);
	}

	render(target: HTMLCanvasElement, draw: StickerPeelDraw) {
		const cssWidth = Math.max(2, draw.cssWidth);
		const cssHeight = Math.max(2, draw.cssHeight);
		const pad = padForSize(cssWidth, cssHeight);
		const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
		const pixelWidth = Math.max(2, Math.round((cssWidth + pad * 2) * dpr));
		const pixelHeight = Math.max(2, Math.round((cssHeight + pad * 2) * dpr));
		const cssCanvasWidth = cssWidth + pad * 2;
		const cssCanvasHeight = cssHeight + pad * 2;

		if (target.width !== pixelWidth || target.height !== pixelHeight) {
			target.width = pixelWidth;
			target.height = pixelHeight;
		}
		target.style.width = `${cssCanvasWidth}px`;
		target.style.height = `${cssCanvasHeight}px`;

		const raster = this.getRaster(draw.image, cssWidth, cssHeight);
		if (!raster) return false;

		const peel = clamp(draw.peel, 0, 1);
		const highlight = clamp(draw.highlight, 0, 1);
		const stickerVerts = buildMesh(cssWidth, cssHeight, pad, peel, draw.mode);

		if (this.fallback || !this.gl || !this.program) {
			const ctx = target.getContext('2d', { alpha: true, colorSpace: 'srgb' } as CanvasRenderingContext2DSettings);
			if (!ctx) return false;
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			ctx.clearRect(0, 0, cssCanvasWidth, cssCanvasHeight);
			drawCanvasMesh(ctx, raster, stickerVerts, this.indices, highlight);
			return true;
		}

		const gl = this.gl;
		if (this.glCanvas.width !== pixelWidth || this.glCanvas.height !== pixelHeight) {
			this.glCanvas.width = pixelWidth;
			this.glCanvas.height = pixelHeight;
			this.applyGlState();
			this.textureRaster = null;
			if (this.indexBuffer) {
				gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
				gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.indices, gl.STATIC_DRAW);
			}
		}

		gl.viewport(0, 0, pixelWidth, pixelHeight);
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
		this.uploadTexture(raster);
		gl.useProgram(this.program);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, this.texture);
		gl.uniform2f(this.uniformSize, cssCanvasWidth, cssCanvasHeight);

		this.drawGlMesh(stickerVerts, highlight, 'back');
		this.drawGlMesh(stickerVerts, highlight, 'front');

		const ctx = target.getContext('2d', { alpha: true, colorSpace: 'srgb' } as CanvasRenderingContext2DSettings);
		if (!ctx) return false;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, pixelWidth, pixelHeight);
		ctx.drawImage(this.glCanvas, 0, 0);
		return true;
	}

	destroy() {
		const gl = this.gl;
		if (gl) {
			if (this.buffer) gl.deleteBuffer(this.buffer);
			if (this.indexBuffer) gl.deleteBuffer(this.indexBuffer);
			if (this.texture) gl.deleteTexture(this.texture);
			if (this.program) gl.deleteProgram(this.program);
		}
		this.buffer = null;
		this.indexBuffer = null;
		this.texture = null;
		this.program = null;
		this.gl = null;
	}
}
