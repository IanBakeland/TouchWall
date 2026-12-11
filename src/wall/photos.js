// The texture arrays of the library (layer = photo id or concept id).
// Port of /project1/photo_lib (photos), /project1/photo_cut (cut-outs), /project1/photo_depth
// (volume maps) and the name_lib / concept_lib text textures of Particle_Web_Final.
//
// Pixels are copied as-is (no colour-space conversion), exactly like TouchDesigner, which
// samples the image values directly in the shader.

import * as THREE from 'three/webgpu';
import { PHOTO_FOLDER } from '../shared/library.js';

// The photos (photo_lib). photos = library.photos (shared/library.js).
// size = 512: the resolution of photo_lib/moviefilein_loader. 213 layers of 512 x 512 RGBA
// are ~223 MB of GPU memory; 1024 would need ~890 MB.
// Rows stay top-down: particles.wgsl flips v in photo().
// contrast = config.field.photoContrast (see stretchContrast()).
// Returns { texture, thumbs } (thumbs: see loadImages()).
export async function loadPhotoTexture(photos, { folder = PHOTO_FOLDER, size = 512, contrast = 0 } = {}) {
	return loadImages(photos.map((p) => folder + p.file), size, false, contrast);
}

// White products on a white studio background have all their tones between light grey and
// white: in the web they read as a flat grey cloud. This stretches each photo's product
// tones (the 2nd..98th percentile of brightness, ignoring the white background) to the full
// range, at most 3x, mixed in by `amount` (0..1). Photos that already use the full range
// hardly change. Not in TouchDesigner. px = RGBA bytes of one photo, changed in place.
export function stretchContrast(px, amount) {
	if (amount <= 0) return;
	const hist = new Uint32Array(256);
	let n = 0;
	for (let j = 0; j < px.length; j += 16) { // every 4th pixel is plenty for the statistics
		const r = px[j];
		const g = px[j + 1];
		const b = px[j + 2];
		const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
		const mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
		if (mx >= 245 && mx - mn <= 12) continue; // the studio background
		hist[(0.299 * r + 0.587 * g + 0.114 * b + 0.5) | 0]++;
		n++;
	}
	if (n < 25) return; // (almost) nothing but background
	const level = (q) => {
		let sum = 0;
		for (let v = 0; v < 256; v++) if ((sum += hist[v]) >= q * n) return v;
		return 255;
	};
	let lo = level(0.02);
	const hi = level(0.98);
	// at most 3x: a narrower range is widened mostly on the side with room, so a light photo
	// gains depth downwards and its whites stay white (a dark photo the other way round)
	const width = Math.max(hi - lo, 85);
	lo -= (width - (hi - lo)) * ((lo + hi) / 2 / 255);
	const lut = new Uint8ClampedArray(256); // per byte value: 256 sums instead of 786 000
	for (let v = 0; v < 256; v++) lut[v] = v + (Math.min(Math.max(((v - lo) * 255) / width, 0), 255) - v) * amount;
	for (let j = 0; j < px.length; j += 4) {
		px[j] = lut[px[j]];
		px[j + 1] = lut[px[j + 1]];
		px[j + 2] = lut[px[j + 2]];
	}
}

// The cut-out photos (photo_cut): the material without its background, the mould of the
// Material Reveal. Premultiplied like photo_cut/null_photos, so filtering never bleeds the
// removed background into the edge, and stored bottom row first (v up, as reveal.wgsl reads
// them, like TouchDesigner). Returns { texture, thumbs }.
export async function loadCutoutTexture(photos, folder = PHOTO_FOLDER, size = 512) {
	return loadImages(photos.map((p) => `${folder}cutout/${String(p.id).padStart(3, '0')}.webp`), size, true);
}

// The volume maps (photo_depth): per cut-out an RGB map, R depth, G shade lit from the top
// left, B how flat the photo is (made by materialen_db_depth/make_depth.py in the TD folder).
// Stored bottom row first like the cut-outs (no alpha, so premultiplying changes nothing).
export async function loadDepthTexture(photos, folder = PHOTO_FOLDER, size = 512) {
	const { texture } = await loadImages(photos.map((p) => `${folder}depth/${String(p.id).padStart(3, '0')}.webp`), size, true);
	return texture;
}

// One line of white Helvetica Bold per text, centred on a 1024 x 64 layer, like the text
// TOP of name_lib (the hidden name inside a material, reveal.wgsl). Long texts shrink so they still fit on one line.
// Only the coverage is stored, in the red channel (8 bit): 4x less memory than RGBA and the
// shaders only need "is there a letter here" (textAt() in sim.wgsl). Bottom row first (v up).
// A text can also be { text, size, tracking }: regular instead of bold, `size` px, `tracking`
// em between the letters, shrunk to fit (the call to touch's instruction: not in TD).
export function createTextTexture(texts, width = 1024, height = 64) {
	const canvas = new OffscreenCanvas(width, height);
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	const layer = width * height;
	const data = new Uint8Array(layer * Math.max(texts.length, 1));
	texts.forEach((text, i) => {
		ctx.setTransform(1, 0, 0, -1, 0, height); // flip: row 0 = bottom of the text
		ctx.clearRect(0, 0, width, height);
		ctx.fillStyle = '#fff';
		if (typeof text === 'object') {
			const fit = (px) => {
				ctx.font = `${px}px Helvetica, Arial, sans-serif`;
				ctx.letterSpacing = `${(text.tracking * px).toFixed(1)}px`;
				return ctx.measureText(text.text).width;
			};
			fit(text.size * Math.min(1, (width * 0.96) / fit(text.size)));
			text = text.text;
		} else {
			// fontsizex in points = min(30, width / (characters * 0.75)); 1 pt = 4/3 px
			const pt = Math.min(30, width / Math.max(text.length * 0.75, 1));
			ctx.font = `bold ${(pt * 4) / 3}px Helvetica, Arial, sans-serif`;
			ctx.letterSpacing = '0px';
		}
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillText(text, width / 2, height / 2);
		const px = ctx.getImageData(0, 0, width, height).data;
		const out = data.subarray(i * layer, (i + 1) * layer);
		for (let j = 0; j < layer; j++) out[j] = px[j * 4 + 3];
	});
	return arrayTexture(data, width, height, Math.max(texts.length, 1), THREE.RedFormat);
}

// Also returns small CPU copies (THUMB x THUMB RGBA per image, top row first, the same pixels
// the GPU gets), so materials.js can tell which colour a form shows where a hand lands.
export const THUMB = 64;

async function loadImages(urls, size, premultiplyAndFlip, contrast = 0) {
	// A texture array needs at least one layer; without it WebGPU fails with an unclear error.
	if (!urls.length) throw new Error('photos.csv lists no photos');

	const bitmaps = await Promise.all(urls.map(loadBitmap));

	const canvas = new OffscreenCanvas(size, size);
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (premultiplyAndFlip) ctx.setTransform(1, 0, 0, -1, 0, size);
	const layerBytes = size * size * 4;
	const data = new Uint8Array(layerBytes * urls.length);
	const thumbs = new Uint8Array(THUMB * THUMB * 4 * urls.length);
	bitmaps.forEach((bitmap, i) => {
		ctx.clearRect(0, 0, size, size);
		ctx.drawImage(bitmap, 0, 0, size, size); // TouchDesigner also stretches to 512 x 512
		const px = ctx.getImageData(0, 0, size, size).data; // straight (not premultiplied) alpha
		stretchContrast(px, contrast);
		if (premultiplyAndFlip) {
			for (let j = 0; j < px.length; j += 4) {
				const a = px[j + 3];
				px[j] = (px[j] * a + 127) / 255;
				px[j + 1] = (px[j + 1] * a + 127) / 255;
				px[j + 2] = (px[j + 2] * a + 127) / 255;
			}
		}
		data.set(px, i * layerBytes);
		thumbs.set(thumbnail(px, size, premultiplyAndFlip), i * THUMB * THUMB * 4);
		bitmap.close();
	});
	return { texture: arrayTexture(data, size, size, urls.length, THREE.RGBAFormat), thumbs };
}

// THUMB x THUMB nearest-pixel copy, top row first (flipped = the image is stored bottom up)
function thumbnail(px, size, flipped) {
	const out = new Uint8Array(THUMB * THUMB * 4);
	const step = size / THUMB;
	for (let ty = 0; ty < THUMB; ty++) {
		const sy = Math.floor((ty + 0.5) * step);
		const row = flipped ? size - 1 - sy : sy;
		for (let tx = 0; tx < THUMB; tx++) {
			const j = (row * size + Math.floor((tx + 0.5) * step)) * 4;
			out.set(px.subarray(j, j + 4), (ty * THUMB + tx) * 4);
		}
	}
	return out;
}

function arrayTexture(data, width, height, depth, format) {
	const tex = new THREE.DataArrayTexture(data, width, height, depth);
	tex.format = format;
	tex.colorSpace = THREE.NoColorSpace;
	tex.minFilter = THREE.LinearFilter;  // sampler0filter = linear
	tex.magFilter = THREE.LinearFilter;
	tex.wrapS = THREE.ClampToEdgeWrapping; // sampler0extend = hold
	tex.wrapT = THREE.ClampToEdgeWrapping;
	tex.generateMipmaps = false;
	tex.needsUpdate = true;
	return tex;
}

async function loadBitmap(url) {
	const res = await fetch(url);
	if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
	return createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}
