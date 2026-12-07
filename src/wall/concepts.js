// Innovation Network: innovation names float in the web as words made of particles.
// Port of /project1/particle_field/geo_concepts (Particle_Web_v28); which words, where and
// for how long is decided in words.js.

import * as THREE from 'three/webgpu';
import { texture, uniform, wgslFn } from 'three/tsl';

import conceptCode from './shaders/concepts.wgsl?raw';
import spriteCode from './shaders/sprite.wgsl?raw';
import { noise, sim } from './particles.js';
import { createPointCloud } from './pointCloud.js';

const conceptStep = wgslFn(conceptCode, [noise, sim]);
const sprite = wgslFn(spriteCode);

// count = particles shared by all words, wordTexture = photos.js createTextTexture,
// wallTexture = the graded wall of this frame (compositor.js), shared = as in particles.js
export function createConcepts({ count, wordTexture, wallTexture, zoneTexture, shared }) {
	const u = {
		rev: uniform(new THREE.Vector4()),
		look: uniform(new THREE.Vector4()),
		timing: uniform(new THREE.Vector4()),
		sim: uniform(new THREE.Vector4()),
		phys: uniform(new THREE.Vector4()),
	};
	const words = texture(wordTexture);
	const wall = texture(wallTexture);

	const cloud = createPointCloud({
		count,
		step: conceptStep,
		inputs: {
			...u,
			...shared.uniforms,
			zoneData: texture(zoneTexture),
			hands: shared.hands,
			words,
			wordsSampler: words,
			wall,
			wallSampler: wall,
			density: shared.density,
			densitySampler: shared.density,
		},
		sprite,
	});

	return {
		...cloud,

		// c = config.concepts, r = config.reveal, f = config.field, ph = config.physics.
		// The uSim / uPhys expressions of geo_concepts/glsl_sim: no damping below 1, only a
		// light wake (letters follow their target exactly anyway).
		update({ c, r, f, ph, time, dt, camDistance }) {
			u.rev.value.set(r.size, r.lift, 0, 0);
			u.look.value.set(c.pointSize, 0, c.textHeight, camDistance);
			u.timing.value.set(time, c.formTime, c.fadeOut, 0);
			u.sim.value.set(dt, f.response, 1, f.orbit);
			u.phys.value.set(0, 0, ph.wake * 0.3, time);
		},
	};
}
