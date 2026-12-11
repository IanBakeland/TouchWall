// The particle wall itself, without input or page: the photos, the phone zones, the web, the
// materials, the words and the image chain. Used by the touch wall (main.js) and by the LED
// portal (src/portal/main.js), so both show exactly the same system.
//
// The caller owns the renderer, the input and the loop. Each frame it passes the touch slots
// (touch.js) and the phone zones (zones.update()); frame() simulates and renders the finished
// image into the current render target (the canvas, or a texture for the portal's LED walls).

import * as THREE from 'three/webgpu';
import { texture, uniform } from 'three/tsl';

import {
	concepts as conceptConfig, connect as connectConfig, field, physics, reveal as revealConfig,
	touch as touchConfig, zones as zoneConfig,
} from '../shared/config.js';
import { fetchColours, fetchConcepts, fetchLibrary } from '../shared/library.js';
import { createTextTexture, loadCutoutTexture, loadDepthTexture, loadPhotoTexture, THUMB } from './photos.js';
import { createZones } from './zones.js';
import { createNetwork } from './network.js';
import { createCompositor } from './compositor.js';
import { createParticles } from './particles.js';
import { createReveal } from './reveal.js';
import { createWallCamera } from './camera.js';

// count = number of web particles, zoneSlots = where the phone zones sit (default ZONE_SLOTS)
export async function createEngine({ renderer, count, zoneSlots }) {
	const library = await fetchLibrary();
	const [
		{ texture: photoTexture, thumbs: photoThumbs }, { texture: cutTexture, thumbs: cutThumbs }, depthTexture,
		concepts, colours,
	] = await Promise.all([
		loadPhotoTexture(library.photos, { contrast: field.photoContrast }),
		loadCutoutTexture(library.photos),
		loadDepthTexture(library.photos),
		fetchConcepts(),
		fetchColours(),
	]);
	// name_lib: the short wall names (capitals), for the hidden name inside a material;
	// the concept names are those short names (innovation_names.csv name_on_wall)
	const nameTexture = createTextTexture(library.photos.map((p) => (concepts[p.id]?.name ?? p.title).trim().toUpperCase()));
	// concept_lib: the same names in lower case, for the floating words (words.wgsl), plus
	// one layer after them: the call to touch's instruction (network.js)
	const wordTexts = concepts.map((c) => c.name.trim().toLowerCase());
	// set apart from the material names: regular and spaced out (they are bold and tight), small enough to sit inside the hole
	wordTexts[concepts.length] = { text: touchConfig.inviteText, size: 30, tracking: 0.08 };
	const conceptTexture = createTextTexture(wordTexts);

	const wallCam = createWallCamera();
	const zones = createZones(library.groups, zoneConfig, zoneSlots);
	const look = { photos: photoThumbs, cuts: cutThumbs, size: THUMB };
	const network = createNetwork({ library: { ...library, concepts }, colours, look });
	const hands = texture(network.texture);
	const compositor = createCompositor({ renderer, cutTexture, conceptTexture, hands });

	// what every particle system reads besides its own parameters
	const shared = {
		uniforms: {
			view: uniform(new THREE.Vector4()),   // (camera x, camera y, wall width, wall height)
			touchA: uniform(new THREE.Matrix4()), // touches 0..3, one column each: (x, y, s, r)
			touchB: uniform(new THREE.Matrix4()), // touches 4..7
		},
		hands,
		density: texture(compositor.densityTexture),
	};
	const wallTexture = compositor.wallTexture;
	const zoneTexture = zones.texture;
	const particles = createParticles({ count, photoTexture, cutTexture, zoneTexture, shared });
	const reveal = createReveal({
		count: revealConfig.points, cutTexture, nameTexture, depthTexture, wallTexture, zoneTexture, shared,
	});
	// one scene per layer: they are rendered into separate images (compositor.js)
	const scenes = Object.fromEntries([['web', particles], ['reveal', reveal]]
		.map(([name, system]) => [name, new THREE.Scene().add(system.mesh)]));

	return {
		library, zones, compositor, particles, reveal, wallCam,

		// width, height = the image in pixels; wall = the visible wall {x, y} in metres
		resize(width, height, wall) {
			compositor.resize(width, height);
			wallCam.resize(wall.x, wall.y);
		},

		// One frame: simulate and draw into the current render target.
		// time = null_time, slots = touch slots (touch.js), phones = zones.update(), wall = {x, y} m,
		// invite = the call to touch { x, y, s, r, text } (invite.js) or null
		frame({ dt, now, time, slots, phones, wall, invite = null }) {
			wallCam.update(time, field.cameraSway);
			network.update({
				dt, now, time, slots, phones, wall, invite,
				cfg: { field, reveal: revealConfig, connect: connectConfig, concepts: conceptConfig, zones: zoneConfig },
			});
			shared.uniforms.view.value.set(0, 0, wall.x, wall.y); // the camera looks at the wall centre
			// each matrix column is one touch (column-major: elements[4k .. 4k+3])
			slots.forEach((t, k) => {
				const e = (k < 4 ? shared.uniforms.touchA : shared.uniforms.touchB).value.elements;
				const c = (k % 4) * 4;
				e[c] = t.x;
				e[c + 1] = t.y;
				e[c + 2] = t.s;
				e[c + 3] = t.r;
			});

			// the web, then its grade: the other layers take their colours from it
			const common = { f: field, ph: physics, time, dt, camDistance: wallCam.distance };
			particles.update({ ...common, renderer, wall, revealOn: revealConfig.on, open: invite });
			renderer.compute(particles.compute);
			compositor.renderWall(scenes.web, wallCam.camera, field);
			compositor.renderWords(wall, conceptConfig);

			// the materials (skipped while switched off)
			if (revealConfig.on) {
				reveal.update({ ...common, r: revealConfig });
				renderer.compute(reveal.compute);
			}
			compositor.renderReveal(revealConfig.on && scenes.reveal, wallCam.camera);

			compositor.render({ wall, time, r: revealConfig, c: conceptConfig, f: field });
			compositor.renderDensity();
		},
	};
}
