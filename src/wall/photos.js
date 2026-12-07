// The texture arrays of the library (layer = photo id or concept id).
// Port of /project1/photo_lib (photos), /project1/photo_cut (cut-outs) and the name_lib /
// concept_lib text textures of Particle_Web_v28.
//
// Pixels are copied as-is (no colour-space conversion), exactly like TouchDesigner, which
// samples the image values directly in the shader.

import * as THREE from 'three/webgpu';
import { PHOTO_FOLDER } from '../shared/library.js';

// The photos (photo_lib). photos = library.photos (shared/library.js).
// size = 512: the resolution of photo_lib/moviefilein_loader. 213 layers of 512 x 512 RGBA
// are ~223 MB of GPU memory; 1024 would need ~890 MB.
// Rows stay top-down: particles.wgsl flips v in photo().
export async function loadPhotoTexture(photos, folder = PHOTO_FOLDER, size = 512) {
	return loadImages(photos.map((p) => folder + p.file), size, false);
}

// The cut-out photos (photo_cut): the material without its background, the mould of the
// Material Reveal. Premultiplied like photo_cut/null_photos, so filtering never bleeds the
// removed background into the edge, and stored bottom row first (v up, as reveal.wgsl reads
// them, like TouchDesigner).
export async function loadCutoutTexture(photos, folder = PHOTO_FOLDER, size = 512) {
	return loadImages(photos.map((p) => `${folder}cutout/${String(p.id).padStart(3, '0')}.webp`), size, true);
}

// One line of white Helvetica Bold per text, centred on a 1024 x 64 layer, like the text
// TOP of name_lib and concept_lib. Long texts shrink so they still fit on one line.
// Only the coverage is stored, in the red channel (8 bit): 4x less memory than RGBA and the
// shaders only need "is there a letter here" (textAt() in sim.wgsl). Bottom row first (v up).
// Returns { texture, widths }: widths[i] = the measured width 0..1 of text i, as the word
// shader of TouchDesigner measures it (see concepts.wgsl).
export function createTextTexture(texts, width = 1024, height = 64) {
	const canvas = new OffscreenCanvas(width, height);
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	const layer = width * height;
	const data = new Uint8Array(layer * Math.max(texts.length, 1));
	const widths = texts.map((text, i) => {
		ctx.setTransform(1, 0, 0, -1, 0, height); // flip: row 0 = bottom of the text
		ctx.clearRect(0, 0, width, height);
		// fontsizex in points = min(30, width / (characters * 0.75)); 1 pt = 4/3 px
		const pt = Math.min(30, width / Math.max(text.length * 0.75, 1));
		ctx.font = `bold ${(pt * 4) / 3}px Helvetica, Arial, sans-serif`;
		ctx.fillStyle = '#fff';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillText(text, width / 2, height / 2);
		const px = ctx.getImageData(0, 0, width, height).data;
		const out = data.subarray(i * layer, (i + 1) * layer);
		for (let j = 0; j < layer; j++) out[j] = px[j * 4 + 3];
		return measureWidth(out, width, height);
	});
	const texture = arrayTexture(data, width, height, Math.max(texts.length, 1), THREE.RedFormat);
	return { texture, widths };
}

// Width of the text in a layer, 0.25..1: 48 columns, 5 rows around the middle, as the
// original word shader does per particle.
function measureWidth(coverage, width, height) {
	let x0 = 1;
	let x1 = 0;
	for (let k = 0; k < 48; k++) {
		const x = (k + 0.5) / 48;
		let a = 0;
		for (let r = 0; r < 5; r++) {
			const row = Math.min(Math.floor((0.3 + 0.1 * r) * height), height - 1);
			a = Math.max(a, coverage[row * width + Math.floor(x * width)] / 255);
		}
		if (a > 0.2) {
			x0 = Math.min(x0, x);
			x1 = Math.max(x1, x);
		}
	}
	return x1 > x0 ? Math.min(Math.max(x1 - x0 + 0.04, 0.25), 1) : 1;
}

async function loadImages(urls, size, premultiplyAndFlip) {
	// A texture array needs at least one layer; without it WebGPU fails with an unclear error.
	if (!urls.length) throw new Error('photos.csv lists no photos');

	const bitmaps = await Promise.all(urls.map(loadBitmap));

	const canvas = new OffscreenCanvas(size, size);
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (premultiplyAndFlip) ctx.setTransform(1, 0, 0, -1, 0, size);
	const layerBytes = size * size * 4;
	const data = new Uint8Array(layerBytes * urls.length);
	bitmaps.forEach((bitmap, i) => {
		ctx.clearRect(0, 0, size, size);
		ctx.drawImage(bitmap, 0, 0, size, size); // TouchDesigner also stretches to 512 x 512
		const px = ctx.getImageData(0, 0, size, size).data; // straight (not premultiplied) alpha
		if (premultiplyAndFlip) {
			for (let j = 0; j < px.length; j += 4) {
				const a = px[j + 3];
				px[j] = (px[j] * a + 127) / 255;
				px[j + 1] = (px[j + 1] * a + 127) / 255;
				px[j + 2] = (px[j + 2] * a + 127) / 255;
			}
		}
		data.set(px, i * layerBytes);
		bitmap.close();
	});
	return arrayTexture(data, size, size, urls.length, THREE.RGBAFormat);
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
