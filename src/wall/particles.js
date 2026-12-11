// The web: the main particle field of the wall (400 000 particles).
// Port of /project1/particle_field/geo_particles (Particle_Web_Final):
//   glsl_field + glsl_sim     -> particleStep() in shaders/particles.wgsl (+ sim.wgsl)
//   glsl_folds (fold light)   -> folds.js, read here as a texture
//   glsl_sphere               -> shaders/glow.wgsl

import * as THREE from 'three/webgpu';
import { texture, uniform, wgsl, wgslFn } from 'three/tsl';

import noiseCode from './shaders/noise.wgsl?raw';
import simCode from './shaders/sim.wgsl?raw';
import particleCode from './shaders/particles.wgsl?raw';
import glowCode from './shaders/glow.wgsl?raw';
import { createFolds } from './folds.js';
import { createPointCloud } from './pointCloud.js';

// simplex noise and the shared physics, used by every particle shader (one copy each)
export const noise = wgsl(noiseCode);
export const sim = wgsl(simCode);
const particleStep = wgslFn(particleCode, [noise, sim]);
const glow = wgslFn(glowCode);

// count = number of particles, photoTexture = photo library, cutTexture = cut-outs (photos.js),
// zoneTexture = zone + group data (zones.js), shared = what every particle system reads
// (main.js): uniforms { view, touchA, touchB }, the hand data and the density texture
export function createParticles({ count, photoTexture, cutTexture, zoneTexture, shared }) {
	// one uniform per vec4 of the GLSL originals (see the header of particles.wgsl)
	const u = {
		wall: uniform(new THREE.Vector4()),
		blob: uniform(new THREE.Vector4()),
		shape: uniform(new THREE.Vector4()),
		flow: uniform(new THREE.Vector4()),
		turb: uniform(new THREE.Vector4()),
		vol: uniform(new THREE.Vector4()),
		sim: uniform(new THREE.Vector4()),
		phys: uniform(new THREE.Vector4()),
		misc: uniform(new THREE.Vector4()),
		stream: uniform(new THREE.Vector4()),
		open: uniform(new THREE.Vector4()), // the call to touch's hole (x, y, strength, radius)
	};

	const photos = texture(photoTexture);
	const cut = texture(cutTexture);
	const folds = createFolds(noise);
	const foldTex = texture(folds.texture);

	const cloud = createPointCloud({
		count,
		step: particleStep,
		inputs: {
			...u,
			...shared.uniforms,
			zoneData: texture(zoneTexture), // read with textureLoad(), so no sampler
			hands: shared.hands,
			photos,
			photosSampler: photos, // wgslFn needs the same texture node for the texture and its sampler
			cut,
			cutSampler: cut,
			folds: foldTex,
			foldsSampler: foldTex,
			density: shared.density,
			densitySampler: shared.density,
		},
		sprite: glow,
	});

	let restart = true;

	return {
		...cloud,
		folds, // the fold pass (folds.js), exposed for debugging and benchmarks

		// Restart the physics on the next step (like parexec_reinit: Initialize + Start).
		reset() {
			restart = true;
		},

		// Copy parameters into the uniforms. `wall` = visible wall size {x, y} in meters.
		// Also renders this frame's fold texture, so call it before renderer.compute().
		// f = config.field, ph = config.physics, open = the call to touch's hole
		// { x, y, s, r } (invite.js) or null.
		update({ renderer, f, ph, revealOn, wall, time, dt, camDistance, open }) {
			folds.update(renderer, wall, time);
			u.wall.value.set(wall.x, wall.y, restart ? 1 : 0, 0);
			u.blob.value.set(f.blobs, f.blobFraction, f.blobSizeMin, f.blobSizeMax);
			u.shape.value.set(f.seed, f.warp, f.edgeDust, f.webAlpha);
			u.flow.value.set(time, f.drift, f.shimmer, f.imageCycle);
			u.turb.value.set(f.turbulence, f.depth, f.freeFraction, 0);
			u.vol.value.set(0, f.depthFog, camDistance, f.shading);
			u.sim.value.set(dt, f.response, f.damping, f.orbit);
			u.phys.value.set(ph.flow, ph.repulsion, ph.wake, time);
			u.misc.value.set(f.pointSize, f.edgeFray, revealOn ? 1 : 0, f.photoBackground);
			u.stream.value.set(f.filaments, f.streamAmount, f.streamSpeed, f.filamentGlow);
			u.open.value.set(open?.x ?? 0, open?.y ?? 0, open?.s ?? 0, open?.r ?? 1);
			restart = false;
		},
	};
}
