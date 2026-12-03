// The particle system: GPU state, one compute step per frame, and the sprites that draw it.
//
// TouchDesigner (geo_particles)              here
//   pointgen_seed + glsl_field (targets)  -> particleStep() in shaders/particles.wgsl
//   feedback_sim + glsl_sim (physics)     -> same function, state in three storage buffers
//   glsl_folds (fold light, per frame)    -> folds.js, read here as a texture
//   null_points + pointsprite_points      -> THREE.Sprite instanced `count` times
//
// Compute in Three.js: instancedArray() storage buffers + a TSL Fn(...).compute(count),
// see https://threejs.org/examples/?q=webgpu_compute_particles

import * as THREE from 'three/webgpu';
import { Fn, If, instanceIndex, instancedArray, texture, uniform, uv, wgsl, wgslFn } from 'three/tsl';

import noiseCode from './shaders/noise.wgsl?raw';
import particleCode from './shaders/particles.wgsl?raw';
import spriteCode from './shaders/sprite.wgsl?raw';
import { createFolds } from './folds.js';
import { view } from '../shared/config.js';

// simplex noise is shared by the particle and the fold shader (one copy of the code)
const noise = wgsl(noiseCode);
const particleStep = wgslFn(particleCode, [noise]);
const sprite = wgslFn(spriteCode);

// count = number of particles, photoTexture = photo library (photos.js),
// zoneTexture = zone + group data (zones.js)
export function createParticles({ count, photoTexture, zoneTexture }) {
	// last frame's state, one vec4 per particle
	const pos = instancedArray(count, 'vec4'); // xyz = position (m), w = point size (px)
	const vel = instancedArray(count, 'vec4'); // xyz = velocity (m/s), w = blobW (2 = on a filament)
	const col = instancedArray(count, 'vec4'); // rgba

	// one uniform per vec4 of the GLSL originals (see the header of particles.wgsl)
	const u = {
		wall: uniform(new THREE.Vector4()),
		blob: uniform(new THREE.Vector4()),
		shape: uniform(new THREE.Vector4()),
		flow: uniform(new THREE.Vector4()),
		turb: uniform(new THREE.Vector4()),
		vol: uniform(new THREE.Vector4()),
		sim: uniform(new THREE.Vector4()),
		misc: uniform(new THREE.Vector4()),
		stream: uniform(new THREE.Vector4()),
		touchA: uniform(new THREE.Matrix4()),
		touchB: uniform(new THREE.Matrix4()),
	};

	const photos = texture(photoTexture);
	const folds = createFolds(noise);
	const foldTex = texture(folds.texture);
	const zoneData = texture(zoneTexture);

	const compute = Fn(() => {
		const i = instanceIndex;
		// The GPU runs threads in groups of 64, so the last group can have threads past the
		// end of the buffers; they must not read or write.
		If(i.lessThan(count), () => {
			const out = particleStep({
				id: i,
				prevP: pos.element(i),
				prevV: vel.element(i),
				prevC: col.element(i),
				...u,
				zoneData, // read with textureLoad(), so no sampler
				photos,
				photosSampler: photos, // wgslFn needs the same texture node for the texture and its sampler
				folds: foldTex,
				foldsSampler: foldTex,
			}).toVar();
			pos.element(i).assign(out.element(0));
			vel.element(i).assign(out.element(1));
			col.element(i).assign(out.element(2));
		});
	})().compute(count);

	// Sprites with a fixed size in pixels (TouchDesigner: sizeaffectedbyfov off).
	// With sizeAttenuation = false three multiplies the scale by the view depth, so a
	// scale of s covers s / (2 tan(hfov / 2)) of the screen width. Point sizes in the
	// TouchDesigner project are pixels of a 1280 px wide render.
	const pixelToScale = (2 * Math.tan(THREE.MathUtils.degToRad(view.fov / 2))) / view.renderWidth;
	const posAttr = pos.toAttribute();
	const material = new THREE.SpriteNodeMaterial({
		transparent: true,
		blending: THREE.NormalBlending, // pointsprite_points: src alpha / one minus src alpha
		depthTest: false,
		depthWrite: false,
	});
	material.sizeAttenuation = false;
	material.positionNode = posAttr.xyz;
	material.scaleNode = posAttr.w.mul(pixelToScale);
	material.colorNode = sprite({ uv: uv(), color: col.toAttribute() });

	const mesh = new THREE.Sprite(material);
	mesh.count = count;
	mesh.frustumCulled = false;

	let restart = true;

	return {
		mesh,
		compute,
		buffers: { pos, vel, col }, // e.g. renderer.getArrayBufferAsync(buffers.pos.value)
		folds, // the fold pass (folds.js), exposed for debugging and benchmarks

		// Restart the physics on the next step (like parexec_reinit: Initialize + Start).
		reset() {
			restart = true;
		},

		// Copy parameters into the uniforms. `wall` = visible wall size {x, y} in meters,
		// `touches` = MAX_TOUCHES x {x, y, s, r}.
		// Also renders this frame's fold texture, so call it before renderer.compute().
		update({ renderer, f, wall, time, dt, camDistance, touches }) {
			folds.update(renderer, wall, time);
			u.wall.value.set(wall.x, wall.y, restart ? 1 : 0, 0);
			u.blob.value.set(f.blobs, f.blobFraction, f.blobSizeMin, f.blobSizeMax);
			u.shape.value.set(f.seed, f.warp, f.edgeDust, f.webAlpha);
			u.flow.value.set(time, f.drift, f.shimmer, f.imageCycle);
			u.turb.value.set(f.turbulence, f.depth, f.freeFraction, 0);
			u.vol.value.set(0, f.depthFog, camDistance, f.shading);
			u.sim.value.set(dt, f.response, f.damping, f.orbit);
			u.misc.value.set(f.pointSize, f.edgeFray, 0, 0);
			u.stream.value.set(f.filaments, f.streamAmount, f.streamSpeed, f.filamentGlow);
			// each matrix column is one touch (column-major: elements[4k .. 4k+3])
			touches.forEach((t, k) => {
				const e = (k < 4 ? u.touchA : u.touchB).value.elements;
				const c = (k % 4) * 4;
				e[c] = t.x;
				e[c + 1] = t.y;
				e[c + 2] = t.s;
				e[c + 3] = t.r;
			});
			restart = false;
		},
	};
}
