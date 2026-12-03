// Loads every photo of the library into one 2D texture array (layer = photo id).
// Port of /project1/photo_lib (loader + tex_photos).
//
// Pixels are copied as-is (no colour-space conversion), exactly like TouchDesigner,
// which samples the JPEG values directly in the shader.

import * as THREE from 'three/webgpu';
import { PHOTO_FOLDER } from '../shared/library.js';

// photos = library.photos (shared/library.js).
// size = 512: the resolution of photo_lib/moviefilein_loader. 213 layers of 512 x 512 RGBA
// are ~223 MB of GPU memory; 1024 would need ~890 MB.
export async function loadPhotoTexture(photos, folder = PHOTO_FOLDER, size = 512) {
	// A texture array needs at least one layer; without it WebGPU fails with an unclear error.
	if (!photos.length) throw new Error(`${folder}photos.csv lists no photos`);

	const bitmaps = await Promise.all(photos.map((p) => loadBitmap(folder + p.file)));

	const canvas = new OffscreenCanvas(size, size);
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	const layerBytes = size * size * 4;
	const data = new Uint8Array(layerBytes * photos.length);
	bitmaps.forEach((bitmap, i) => {
		ctx.clearRect(0, 0, size, size);
		ctx.drawImage(bitmap, 0, 0, size, size); // TouchDesigner also stretches to 512 x 512
		data.set(ctx.getImageData(0, 0, size, size).data, i * layerBytes);
		bitmap.close();
	});

	const tex = new THREE.DataArrayTexture(data, size, size, photos.length);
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
	return createImageBitmap(await res.blob(), { colorSpaceConversion: 'none' });
}
