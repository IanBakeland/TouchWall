// A@W Materiaalmuur on the web: entry point, render loop and colour grade.
//
// TouchDesigner network               here
//   photo_lib                      -> photos.js (+ shared/library.js for the CSV files)
//   touch_input                    -> touch.js
//   filter_zones                   -> zones.js (+ server/ for the phones)
//   particle_field/geo_particles   -> particles.js + folds.js + shaders/*.wgsl
//   particle_field/cam_wall        -> camera.js
//   render_wall -> glsl_grade      -> pass() -> shaders/grade.wgsl (below)
//   speed_time (Flow Speed)        -> `time` (below)

import * as THREE from 'three/webgpu';
import { pass, screenUV, uniform, wgslFn } from 'three/tsl';

import './style.css';
import gradeCode from './shaders/grade.wgsl?raw';
import { field, touch as touchConfig, view, zones as zoneConfig } from '../shared/config.js';
import { fetchLibrary } from '../shared/library.js';
import { loadPhotoTexture } from './photos.js';
import { createZones } from './zones.js';
import { createParticles } from './particles.js';
import { createTouch } from './touch.js';
import { createWallCamera } from './camera.js';
import { createGui } from './gui.js';
import { connectPhones } from './phoneLink.js';
import { ONLINE, wallRoom } from '../shared/phoneApi.js';
import { createOverlay } from './overlay.js';

const canvas = document.querySelector('#wall');
const message = document.querySelector('#message');

init().catch((err) => {
	console.error(err);
	showMessage(`Could not start: ${err.message}`);
});

async function init() {
	if (!navigator.gpu) {
		showMessage('This browser has no WebGPU. Use a recent Chrome, Edge or Safari 26.');
		return;
	}

	const renderer = new THREE.WebGPURenderer({ canvas, antialias: false });
	await renderer.init();
	if (!renderer.backend.isWebGPUBackend) {
		showMessage('WebGPU could not start on this device (the wall needs WGSL compute).');
		return;
	}
	// TouchDesigner shows the computed values as they are: no tone mapping, no sRGB encode.
	renderer.toneMapping = THREE.NoToneMapping;
	renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
	renderer.setClearColor(0x000000, 1);
	// The wall runs unattended for days. If the GPU is reset (driver update, sleep, crash)
	// the WebGPU device is gone and the image would freeze, so start the page again.
	renderer.onDeviceLost = (info) => {
		console.error('WebGPU device lost:', info.message);
		showMessage('The graphics card was reset. Restarting…');
		setTimeout(() => location.reload(), 2000);
	};

	showMessage('Loading photos…');
	const library = await fetchLibrary();
	const photoTexture = await loadPhotoTexture(library.photos);
	showMessage('');

	const params = new URLSearchParams(location.search);
	// ?points= must be a positive whole number; anything else falls back to the default.
	const pointsParam = Math.floor(Number(params.get('points')));
	const count = pointsParam > 0 ? pointsParam : field.numPoints;

	const scene = new THREE.Scene();
	const wallCam = createWallCamera();
	const zones = createZones(library.groups, zoneConfig);
	const particles = createParticles({ count, photoTexture, zoneTexture: zones.texture });
	scene.add(particles.mesh);

	// The visible wall in meters; set by resize() (depends on the fit mode).
	const wall = { x: field.wallSizeX, y: field.wallSizeY };
	const fit = params.get('fit') || view.fit;

	const touch = createTouch(canvas, touchConfig, () => wall);

	const overlay = createOverlay({ canvas, camera: wallCam.camera, library, cfg: zoneConfig });
	const room = wallRoom();
	connectPhones({
		room,
		onZones: zones.setAssignments,
		// local server: the first address is usually Wi-Fi (more with Ethernet or a VPN)
		onInfo: ({ phoneUrls }) => phoneUrls[0] && overlay.setJoin(phoneUrls[0], true),
		onStatus: overlay.setOnline,
	});
	if (ONLINE) overlay.setJoin(new URL(`phone.html?room=${room}`, location.href).href, false);

	// render_wall -> glsl_grade
	const grade = wgslFn(gradeCode);
	const uGrade = uniform(new THREE.Vector4());
	const renderPipeline = new THREE.RenderPipeline(renderer);
	const scenePass = pass(scene, wallCam.camera);
	const sceneTex = scenePass.getTextureNode();
	renderPipeline.outputNode = grade({ sceneTex, sceneSampler: sceneTex, uv: screenUV, g: uGrade });

	// 'fill': the canvas covers the window and the wall height follows its aspect ratio.
	// 'wall': letterbox the canvas to wallSizeX x wallSizeY (TouchDesigner: 1280 x 533).
	function resize() {
		let w = window.innerWidth;
		let h = window.innerHeight;
		wall.x = field.wallSizeX;
		if (fit === 'wall') {
			wall.y = field.wallSizeY;
			w = Math.min(w, h * (wall.x / wall.y));
			h = w / (wall.x / wall.y);
		} else {
			wall.y = wall.x * (h / w);
		}
		renderer.setPixelRatio(Math.min(window.devicePixelRatio, view.maxPixelRatio));
		renderer.setSize(Math.floor(w), Math.floor(h));
		wallCam.resize(wall.x, wall.y);
	}
	window.addEventListener('resize', resize);
	resize();

	const stats = { fps: 0 };
	const gui = createGui({
		field,
		touch: touchConfig,
		zones: zoneConfig,
		groups: library.groups,
		stats,
		onSeed: () => particles.reset(),
		onWallSize: resize,
	});
	let guiVisible = false;
	gui.show(guiVisible);

	window.addEventListener('keydown', (e) => {
		if (e.target instanceof HTMLInputElement) return; // typing a value in the panel
		const key = e.key.toLowerCase();
		if (key === 'h') gui.show((guiVisible = !guiVisible));
		if (key === 't') touchConfig.testTouch = !touchConfig.testTouch;
		if (key === 'f') toggleFullscreen();
		if (key === 'u') overlay.toggle();
	});

	// null_time: integrated Flow Speed, loops at 10000 like speed_time.
	// ?t=<seconds> starts at a given time, e.g. to compare a frame with TouchDesigner.
	let time = Number(params.get('t')) || 0;
	// for debugging and benchmarking in the browser console
	window.wall = { get time() { return time; }, stats, renderer, particles, zones, renderPipeline };
	let last = performance.now();
	let fpsTime = 0;
	let fpsFrames = 0;

	renderer.setAnimationLoop(() => {
		const now = performance.now();
		// Capped: after a hidden tab or a long hitch, one huge step would make the touch
		// fades and the camera jump. The shader clamps its own spring step further.
		const dt = Math.min((now - last) / 1000, 0.1);
		last = now;

		time = (time + dt * field.flowSpeed) % 10000;
		wallCam.update(time, field.cameraSway);

		overlay.update(zones.update(dt, now / 1000));
		particles.update({
			renderer,
			f: field,
			wall,
			time,
			dt,
			camDistance: wallCam.distance,
			touches: touch.update(dt),
		});
		uGrade.value.set(field.vibrance, field.contrast, field.warmth, field.exposure);

		renderer.compute(particles.compute);
		renderPipeline.render();

		fpsFrames++;
		fpsTime += dt;
		if (fpsTime >= 0.5) {
			stats.fps = Math.round(fpsFrames / fpsTime);
			fpsFrames = 0;
			fpsTime = 0;
		}
	});
}

function showMessage(text) {
	message.textContent = text;
	message.hidden = !text;
}

function toggleFullscreen() {
	if (document.fullscreenElement) document.exitFullscreen();
	// can be refused (e.g. not started by a key press in some browsers): ignore that
	else document.documentElement.requestFullscreen().catch(() => {});
}
