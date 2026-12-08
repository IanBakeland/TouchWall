// TouchWall: entry point, application flow, render loop and colour grade.
//
// Flow (LiDAR mode, the default):
//   setup      connect to the LiDAR bridge, learn the empty wall, load the photos
//   calibrate  the operator touches four targets on the projected image   (only if none saved)
//   verify     the operator checks touches land under the hand, Enter starts the wall
//   live       the particle wall, steered by LiDAR touches
// With a saved calibration the wall goes from setup straight to live, so a restart needs no
// operator. ?input=mouse skips all of it and uses the mouse (development).
//
// TouchDesigner network               here
//   photo_lib, photo_cut, photo_depth,
//   name_lib, concept_lib                       -> photos.js (+ shared/library.js for the CSV files)
//   touch_input (+ script_touch_vel)            -> touch.js
//   filter_zones                                -> zones.js (+ server/ for the phones)
//   script_reveal / _connect / _concepts        -> network.js (materials.js, links.js, words.js)
//   particle_field/geo_particles                -> particles.js + folds.js (the web)
//   particle_field/geo_reveal                   -> reveal.js (the material at every hand)
//   particle_field/glsl_words                   -> compositor.js + shaders/words.wgsl
//   particle_field/cam_wall                     -> camera.js
//   render_* -> grade -> reveal -> halo -> bloom -> compositor.js
//   (join panel + QR code, phone zone tags)     -> overlay.js (not in TouchDesigner)
//   speed_time (Flow Speed)                     -> `time` (below)

import * as THREE from 'three/webgpu';
import { texture, uniform } from 'three/tsl';

import './style.css';
import {
	concepts as conceptConfig, connect as connectConfig, field, physics, reveal as revealConfig,
	touch as touchConfig, view, zones as zoneConfig,
} from '../shared/config.js';
import { fetchColours, fetchConcepts, fetchLibrary } from '../shared/library.js';
import { createTextTexture, loadCutoutTexture, loadDepthTexture, loadPhotoTexture, THUMB } from './photos.js';
import { createZones } from './zones.js';
import { createNetwork } from './network.js';
import { createCompositor } from './compositor.js';
import { createParticles } from './particles.js';
import { createReveal } from './reveal.js';
import { createTouch } from './touch.js';
import { createInvite, drawInvite } from './invite.js';
import { createWallCamera } from './camera.js';
import { createGui } from './gui.js';
import { connectPhones } from './phoneLink.js';
import { ONLINE, PHONE_PAGE, wallRoom } from '../shared/phoneApi.js';
import { createOverlay } from './overlay.js';
import { createLidar } from '../lidar/lidar.js';
import { createOps } from '../ops/ops.js';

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

	const params = new URLSearchParams(location.search);
	// ?input=mouse: development without a LiDAR: no setup screens, the mouse is the input.
	// The online demo (GitHub Pages, built with VITE_INPUT=mouse) has no LiDAR either, so it
	// starts that way too; ?input=lidar overrides it.
	const defaultInput = import.meta.env.VITE_INPUT === 'mouse' ? 'mouse' : 'lidar';
	const mouseOnly = (params.get('input') || defaultInput) === 'mouse';
	if (mouseOnly) {
		touchConfig.useMouse = true;
		touchConfig.useLidar = false;
	}
	const stats = { fps: 0, count: 0, particles: 'loading photos…' };
	let stage = mouseOnly ? 'live' : 'setup';
	let debug = params.has('debug');
	let particlesReady = false;
	let canvasSized = false;
	let touch = null;

	// The LiDAR starts first, so the operator sees its status while the photos load.
	const lidar = mouseOnly ? null : createLidar({
		onFrame() {
			advance();
			// Only the live wall reacts: touches during calibration are for the targets.
			touch?.setLidar(stage === 'live' ? lidar.touches : []);
		},
	});
	const ops = lidar && createOps({
		lidar,
		stats,
		// the projected image = the particle canvas (the window until it is sized)
		imageRect: () => (canvasSized ? canvas.getBoundingClientRect()
			: { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }),
	});
	if (ops) requestAnimationFrame(function drawOps() {
		ops.draw(stage, debug);
		requestAnimationFrame(drawOps);
	});

	// Move through the flow when the LiDAR is ready for the next step.
	function advance() {
		if (stage === 'setup' && lidar.status.state === 'ok' && !lidar.learning && lidar.ready) {
			if (!lidar.calibrated) setStage('calibrate');
			else if (particlesReady) setStage('live');
		} else if (stage === 'calibrate' && !lidar.calibrating && lidar.calibrated) {
			setStage('verify'); // the four corners were just captured
		}
	}
	function setStage(next) {
		const previous = stage;
		// Set first: the lidar calls onFrame() -> advance() right away, which must see the new stage.
		stage = next;
		if (next === 'calibrate') lidar.startCalibration();
		else if (previous === 'calibrate') lidar.cancelCalibration();
	}

	// Operator keys (LiDAR mode). Registered before the photos load, so calibration can start
	// at once on a new installation.
	if (lidar) window.addEventListener('keydown', (e) => {
		if (e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLInputElement) return;
		const key = e.key.toLowerCase();
		const canGoLive = particlesReady && lidar.calibrated;
		if (key === 'd') debug = !debug;
		else if (key === 'c') setStage('calibrate');
		else if (key === 'v' && lidar.calibrated) setStage('verify');
		else if ((key === 'enter' || key === 'escape') && stage === 'verify' && canGoLive) setStage('live');
		else if (key === 'escape' && stage === 'calibrate') {
			if (canGoLive) setStage('live'); // keep the previous calibration
			else lidar.startCalibration(); // nothing to go back to: start the targets again
		} else if (key === 'b') lidar.relearn();
		else if (key === 'arrowleft') lidar.rotate(e.shiftKey ? -10 : -1);
		else if (key === 'arrowright') lidar.rotate(e.shiftKey ? 10 : 1);
		else if (key === 'm') lidar.toggleMirror();
	});

	if (mouseOnly) showMessage('Loading photos…');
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
	// concept_lib: the same names in lower case, for the floating words (words.wgsl)
	const conceptTexture = createTextTexture(concepts.map((c) => c.name.trim().toLowerCase()));
	showMessage('');
	// ?points= must be a positive whole number; anything else falls back to the default.
	const pointsParam = Math.floor(Number(params.get('points')));
	const count = pointsParam > 0 ? pointsParam : field.numPoints;
	stats.count = count;

	const wallCam = createWallCamera();
	const zones = createZones(library.groups, zoneConfig);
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

	// The visible wall in meters; set by resize() (depends on the fit mode).
	const wall = { x: field.wallSizeX, y: field.wallSizeY };
	const fit = params.get('fit') || view.fit;

	touch = createTouch(canvas, touchConfig, () => wall);
	drawInvite(document.querySelector('.invite-hand'), document.querySelector('.invite-ring'));
	const invite = createInvite(document.querySelector('#invite'), canvas, touchConfig);

	const overlay = createOverlay({ canvas, camera: wallCam.camera, library, cfg: zoneConfig });
	const room = wallRoom();
	connectPhones({
		room,
		onZones: zones.setAssignments,
		// local server: the first address is usually Wi-Fi (more with Ethernet or a VPN)
		onInfo: ({ phoneUrls }) => phoneUrls[0] && overlay.setJoin(phoneUrls[0], true),
		onStatus: overlay.setOnline,
	});
	if (ONLINE) overlay.setJoin(new URL(`${PHONE_PAGE}?room=${room}`, location.href).href, false);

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
		const size = renderer.getDrawingBufferSize(new THREE.Vector2());
		compositor.resize(size.x, size.y);
		wallCam.resize(wall.x, wall.y);
		canvasSized = true;
	}
	window.addEventListener('resize', resize);
	resize();

	const gui = createGui({
		field,
		physics,
		reveal: revealConfig,
		connect: connectConfig,
		concepts: conceptConfig,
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
	window.wall = { get time() { return time; }, get stage() { return stage; }, stats, renderer, particles, reveal,
		zones, compositor, lidar };
	let last = performance.now();
	let fpsTime = 0;
	let fpsFrames = 0;

	renderer.setAnimationLoop(() => {
		const now = performance.now();
		// Capped: after a hidden tab or a long hitch, one huge step would make the touch
		// fades and the camera jump. The shader clamps its own spring step further.
		const dt = Math.min((now - last) / 1000, 0.1);
		last = now;
		// The setup screens cover the whole wall: no point simulating 400 000 particles
		// nobody sees. The GPU starts working when the wall goes live.
		if (stage !== 'live') {
			invite.reset();
			touch.setInvite(null);
			return;
		}

		time = (time + dt * field.flowSpeed) % 10000;
		wallCam.update(time, field.cameraSway);

		const phones = zones.update(dt, now / 1000);
		overlay.update(phones);
		const slots = touch.update(dt);
		// one frame behind the touches: invisible, and it needs this frame's `touching`
		touch.setInvite(invite.update(dt, touch.touching, wall));
		network.update({
			dt, now: now / 1000, time, slots, phones, wall,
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
		const camDistance = wallCam.distance;
		const common = { f: field, ph: physics, time, dt, camDistance };
		particles.update({ ...common, renderer, wall, revealOn: revealConfig.on });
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

		fpsFrames++;
		fpsTime += dt;
		if (fpsTime >= 0.5) {
			stats.fps = Math.round(fpsFrames / fpsTime);
			fpsFrames = 0;
			fpsTime = 0;
		}
	});
	particlesReady = true;
	stats.particles = 'ready';
	if (lidar) advance();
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
