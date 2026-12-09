// Material Reveal: at every hand the material of that spot is built from its own particles,
// with the cut-out photo as the mould. Port of /project1/particle_field/geo_reveal
// (Particle_Web_Final); which material each hand shows is decided in materials.js.

import * as THREE from 'three/webgpu';
import { texture, uniform, wgslFn } from 'three/tsl';

import revealCode from './shaders/reveal.wgsl?raw';
import spriteCode from './shaders/sprite.wgsl?raw';
import { noise, sim } from './particles.js';
import { createPointCloud } from './pointCloud.js';

const revealStep = wgslFn(revealCode, [noise, sim]);
const sprite = wgslFn(spriteCode);

// count = particles shared by all hands, cutTexture / nameTexture / depthTexture = photos.js,
// wallTexture = the graded wall of this frame (compositor.js), shared = as in particles.js
export function createReveal({ count, cutTexture, nameTexture, depthTexture, wallTexture, zoneTexture, shared }) {
	const u = {
		rev: uniform(new THREE.Vector4()),
		look: uniform(new THREE.Vector4()),
		form: uniform(new THREE.Vector4()),
		org: uniform(new THREE.Vector4()),
		relTime: uniform(0),
		vol: uniform(new THREE.Vector4()),
		sim: uniform(new THREE.Vector4()),
		phys: uniform(new THREE.Vector4()),
	};
	const cut = texture(cutTexture);
	const names = texture(nameTexture);
	const depth = texture(depthTexture);
	const wall = texture(wallTexture);

	const cloud = createPointCloud({
		count,
		step: revealStep,
		inputs: {
			...u,
			...shared.uniforms,
			zoneData: texture(zoneTexture),
			hands: shared.hands,
			cut,
			cutSampler: cut,
			names,
			namesSampler: names,
			depth,
			depthSampler: depth,
			wall,
			wallSampler: wall,
			density: shared.density,
			densitySampler: shared.density,
		},
		sprite,
	});

	return {
		...cloud,

		// r = config.reveal, f = config.field, ph = config.physics. The uSim / uPhys
		// expressions of geo_reveal/glsl_sim: calmer flow, no repulsion, 60% wake.
		update({ r, f, ph, time, dt, camDistance }) {
			u.rev.value.set(r.size, r.lift, r.hands, time);
			u.look.value.set(r.pointSize, r.relief, r.tremble, camDistance);
			u.form.value.set(r.formTime, r.travel, r.reach, r.tilt * Math.PI / 180);
			u.org.value.set(r.organic, r.density, r.hidden, r.hiddenRhythm);
			u.relTime.value = r.release;
			u.vol.value.set(r.volume, r.volumeDepth, 0, 0);
			u.sim.value.set(dt, f.response, f.damping, f.orbit);
			u.phys.value.set(ph.flow * 0.2, 0, ph.wake * 0.6, time);
		},
	};
}
