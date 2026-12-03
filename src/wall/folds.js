// The fold texture: surface light and fold height for the whole wall, once per frame.
// Port of /project1/particle_field/geo_particles/glsl_folds (768 x 320, rgba16float).
//
// Why a separate pass: the folds only depend on the wall position, not on the particle.
// Computing them per particle cost 8 noise calls x 400 000 particles every frame; a
// 768 x 320 texture is 245 760 texels and every particle just reads one filtered value.

import * as THREE from 'three/webgpu';
import { uniform, uv, wgslFn } from 'three/tsl';

import foldsCode from './shaders/folds.wgsl?raw';

const WIDTH = 768;  // glsl_folds resolutionw
const HEIGHT = 320; // glsl_folds resolutionh

export function createFolds(noise) {
	const target = new THREE.RenderTarget(WIDTH, HEIGHT, {
		type: THREE.HalfFloatType, // the light term goes above 1, so 8 bit would clip it
		depthBuffer: false,
		magFilter: THREE.LinearFilter,
		minFilter: THREE.LinearFilter,
		generateMipmaps: false,
	});
	const uFold = uniform(new THREE.Vector4());

	// fragmentNode writes the shader result straight into the texture (no lighting,
	// no colour management): it is data, not a picture.
	const material = new THREE.NodeMaterial();
	material.fragmentNode = wgslFn(foldsCode, [noise])({ uv: uv(), fold: uFold });
	const quad = new THREE.QuadMesh(material);

	return {
		texture: target.texture,

		// wall = visible wall size {x, y} in meters, time = flow time (null_time)
		update(renderer, wall, time) {
			uFold.value.set(wall.x, wall.y, time, 0);
			const previous = renderer.getRenderTarget();
			renderer.setRenderTarget(target);
			quad.render(renderer);
			renderer.setRenderTarget(previous);
		},
	};
}
