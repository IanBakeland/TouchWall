// The image chain after the particles: grade, material + word layers, halo, bloom, and the
// small density image the physics reads back.
//
// TouchDesigner (/project1/particle_field, Particle_Web_v28)   here
//   render_wall -> glsl_grade                    renderWall(): wallRT -> grade.wgsl -> gradeRT
//   render_reveal, render_concepts               renderLayer(): revealRT, wordsRT
//   glsl_reveal -> glsl_halo (+ blur_halo)       composite.wgsl
//   bloom_blur -> bloom_level -> bloom_add       gaussianBlur() of that, x Bloom, added
//   density_src -> density_blur -> fb_density    renderDensity(): density.wgsl -> densityRT
// glsl_labels (opacity 0) and glsl_cta (phone "caught" text) are left out, see DESIGN.md.
//
// The graded wall is a texture of its own (not only a step in the output chain) because
// the material and word particles take their colours from it in the same frame.
// Blur sizes are TouchDesigner pixels of a 1280 px wide render: the blurs run at that
// resolution (resolutionScale), so they look the same on any screen.

import * as THREE from 'three/webgpu';
import { convertToTexture, screenUV, texture, uniform, uv, vec4, wgslFn } from 'three/tsl';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';

import gradeCode from './shaders/grade.wgsl?raw';
import compositeCode from './shaders/composite.wgsl?raw';
import densityCode from './shaders/density.wgsl?raw';
import { view as viewConfig } from '../shared/config.js';

const DENSITY_W = 192; // density_src resolution
const DENSITY_H = 80;
const HALO_SIZE = 1280 * 0.012; // blur_halo: max(4, width * 0.012)
const BLOOM_SIZE = 22;          // bloom_blur

const target = (w, h) => new THREE.RenderTarget(w, h, {
	type: THREE.HalfFloatType, // light above 1 (bloom, lifted colours) must not clip
	depthBuffer: false,
	generateMipmaps: false,
});

// A TouchDesigner blur filter size (px) as the sigma of gaussianBlur(): its kernel reaches
// 3 + 2 sigma pixels to each side.
const sigmaFor = (size) => Math.max(Math.round((size - 3) / 2), 1);

// cutTexture = cut-out photos (photos.js), hands = the hand data texture node (network.js)
export function createCompositor({ renderer, cutTexture, hands }) {
	const wallRT = target(1, 1);
	const gradeRT = target(1, 1);
	const revealRT = target(1, 1);
	const wordsRT = target(1, 1);
	const densityRT = target(DENSITY_W, DENSITY_H);
	densityRT.texture.minFilter = THREE.LinearFilter;
	densityRT.texture.magFilter = THREE.LinearFilter;

	// render_wall -> glsl_grade
	const uGrade = uniform(new THREE.Vector4());
	const wallTex = texture(wallRT.texture);
	const gradeQuad = new THREE.QuadMesh(new THREE.NodeMaterial());
	gradeQuad.material.fragmentNode = wgslFn(gradeCode)({ sceneTex: wallTex, sceneSampler: wallTex, uv: uv(), g: uGrade });

	// density_src -> density_blur
	const revealTex = texture(revealRT.texture);
	const wordsTex = texture(wordsRT.texture);
	const densityQuad = new THREE.QuadMesh(new THREE.NodeMaterial());
	densityQuad.material.fragmentNode = wgslFn(densityCode)({
		wall: wallTex, wallSampler: wallTex,
		reveal: revealTex, revealSampler: revealTex,
		words: wordsTex, wordsSampler: wordsTex,
		uv: uv(),
	});

	// glsl_reveal -> glsl_halo -> bloom
	const u = {
		view: uniform(new THREE.Vector4()),
		rev: uniform(new THREE.Vector4()),
		timing: uniform(new THREE.Vector4()),
		look: uniform(new THREE.Vector4()),
	};
	const uBloom = uniform(0);
	const gradeTex = texture(gradeRT.texture);
	const cut = texture(cutTexture);
	const wordsBlur = gaussianBlur(wordsTex, null, sigmaFor(HALO_SIZE));
	const composed = convertToTexture(wgslFn(compositeCode)({
		wall: gradeTex, wallSampler: gradeTex,
		cut, cutSampler: cut,
		reveal: revealTex, revealSampler: revealTex,
		words: wordsTex, wordsSampler: wordsTex,
		wordsBlur, wordsBlurSampler: wordsBlur,
		hands,
		uv: screenUV,
		...u,
	}));
	const bloom = gaussianBlur(composed, null, sigmaFor(BLOOM_SIZE));
	const renderPipeline = new THREE.RenderPipeline(renderer);
	renderPipeline.outputNode = vec4(composed.rgb.add(bloom.rgb.mul(uBloom)), 1);

	function renderTo(rt, draw, alpha) {
		const previous = renderer.getRenderTarget();
		const clearAlpha = renderer.getClearAlpha();
		renderer.setClearAlpha(alpha);
		renderer.setRenderTarget(rt);
		draw();
		renderer.setRenderTarget(previous);
		renderer.setClearAlpha(clearAlpha);
	}

	return {
		wallTexture: gradeRT.texture, // the graded wall, for the material and word particles
		densityTexture: densityRT.texture,
		renderPipeline,

		// width, height = drawing buffer size in pixels
		resize(width, height) {
			for (const rt of [wallRT, gradeRT, revealRT, wordsRT]) rt.setSize(width, height);
			const scale = viewConfig.renderWidth / width;
			wordsBlur.resolutionScale = scale;
			bloom.resolutionScale = scale;
		},

		// The web (black background), then its colour grade.
		// f = config.field (vibrance, contrast, warmth, exposure)
		renderWall(scene, camera, f) {
			renderTo(wallRT, () => renderer.render(scene, camera), 1);
			uGrade.value.set(f.vibrance, f.contrast, f.warmth, f.exposure);
			renderTo(gradeRT, () => gradeQuad.render(renderer), 1);
		},

		// A transparent particle layer: 'reveal' or 'words'. scene = null clears it (off).
		renderLayer(name, scene, camera) {
			renderTo(name === 'reveal' ? revealRT : wordsRT, () => {
				if (scene) renderer.render(scene, camera);
				else renderer.clear();
			}, 0);
		},

		// Last: this frame's density, read by the physics in the next frame.
		renderDensity() {
			renderTo(densityRT, () => densityQuad.render(renderer), 1);
		},

		// wall = visible wall {x, y}, r = config.reveal, c = config.concepts, f = config.field
		render({ wall, time, r, c, f }) {
			u.view.value.set(0, 0, wall.x, wall.y);
			u.rev.value.set(r.size, r.lift, 0, time);
			u.timing.value.set(r.formTime, r.travel, r.release, 0);
			u.look.value.set(r.backing, r.on ? 1 : 0, c.halo, 0.08);
			uBloom.value = f.bloom;
			renderPipeline.render();
		},
	};
}
