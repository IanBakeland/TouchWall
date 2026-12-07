// What the three particle systems share: GPU state, one compute step per frame, and the
// sprites that draw it.
//
// TouchDesigner (geo_particles, geo_reveal, geo_concepts)   here
//   glsl_field (targets) + feedback_sim + glsl_sim         -> step(): one WGSL function per
//                                                             system, state in three buffers
//   null_points + pointsprite_points                       -> THREE.Sprite instanced `count` times
//
// Compute in Three.js: instancedArray() storage buffers + a TSL Fn(...).compute(count),
// see https://threejs.org/examples/?q=webgpu_compute_particles

import * as THREE from 'three/webgpu';
import { Fn, If, instanceIndex, instancedArray, uv } from 'three/tsl';
import { view } from '../shared/config.js';

// count = number of particles, step = wgslFn of the system (returns mat4x4f: position +
// size, velocity + blobW, colour), inputs = its other parameters by name, sprite = wgslFn
// of the point look (uv, color).
export function createPointCloud({ count, step, inputs, sprite }) {
	// last frame's state, one vec4 per particle
	const pos = instancedArray(count, 'vec4'); // xyz = position (m), w = point size (px)
	const vel = instancedArray(count, 'vec4'); // xyz = velocity (m/s), w = blobW
	const col = instancedArray(count, 'vec4'); // rgba

	const compute = Fn(() => {
		const i = instanceIndex;
		// The GPU runs threads in groups of 64, so the last group can have threads past the
		// end of the buffers; they must not read or write.
		If(i.lessThan(count), () => {
			const out = step({ id: i, prevP: pos.element(i), prevV: vel.element(i), prevC: col.element(i), ...inputs }).toVar();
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

	return { mesh, compute, buffers: { pos, vel, col } };
}
