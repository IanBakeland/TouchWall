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
// The particle system itself is built and run by engine.js (shared with the LED portal page);
// this file adds the input, the phones' room, the setup flow and the loop.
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
//   (phone zone tags)                           -> overlay.js (not in TouchDesigner)
//   speed_time (Flow Speed)                     -> `time` (below)

import * as THREE from 'three/webgpu';

import './style.css';
import {
	concepts as conceptConfig, connect as connectConfig, field, physics, reveal as revealConfig,
	touch as touchConfig, view, zones as zoneConfig,
} from '../shared/config.js';
import { createEngine } from './engine.js';
import { createTouch } from './touch.js';
import { createInvite } from './invite.js';
import { createGui } from './gui.js';
import { connectPhones } from './phoneLink.js';
import { wallRoom } from '../shared/phoneApi.js';
import { createOverlay } from './overlay.js';
import { createLidar } from '../lidar/lidar.js';
import { createPresence } from '../lidar/presence.js';
import { createOps } from '../ops/ops.js';
import { frameDrawn, ready, recover, startWatchdog } from '../shared/watchdog.js';

const canvas = document.querySelector('#wall');
const message = document.querySelector('#message');

init().catch((err) => {
	console.error(err);
	showMessage(`Could not start: ${err.message}`);
	if (window.touchwallApp) recover(`start failed: ${err.message}`); // the desktop app tries again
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
	// the WebGPU device is gone and the image would freeze, so start the page again (watchdog.js).
	renderer.onDeviceLost = (info) => {
		showMessage('The graphics card was reset. Restarting…');
		recover(`WebGPU device lost: ${info.message}`);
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
	// someone near the wall? (the ESP32 distance sensor, same bridge)
	const presence = mouseOnly ? null : createPresence({ cfg: touchConfig });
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
	// ?points= must be a positive whole number; anything else falls back to the default.
	const pointsParam = Math.floor(Number(params.get('points')));
	const count = pointsParam > 0 ? pointsParam : field.numPoints;
	stats.count = count;
	const engine = await createEngine({ renderer, count });
	const { library, zones, compositor, particles, reveal, wallCam } = engine;
	showMessage('');

	// The visible wall in meters; set by resize() (depends on the fit mode).
	const wall = { x: field.wallSizeX, y: field.wallSizeY };
	const fit = params.get('fit') || view.fit;

	touch = createTouch(canvas, touchConfig, () => wall);
	const invite = createInvite(document.querySelector('#invite'), canvas, touchConfig);

	const overlay = createOverlay({ canvas, camera: wallCam.camera, library, cfg: zoneConfig });
	// the QR code is printed, not on the wall (npm run qr-pdf); its room code is this one
	connectPhones({ room: wallRoom(), onZones: zones.setAssignments });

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
		engine.resize(size.x, size.y, wall);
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
		sensor: presence?.status,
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

	let liveFrames = 0;
	renderer.setAnimationLoop(() => {
		frameDrawn();
		// ready for the watchdog's window swap: the wall has drawn, or an operator is needed
		if (stage === 'calibrate' || stage === 'verify' || (stage === 'live' && ++liveFrames >= 2)) ready();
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
		const phones = zones.update(dt, now / 1000);
		overlay.update(phones);
		const slots = touch.update(dt);
		// Without a distance sensor (mouse mode, unplugged) the wall cannot see anyone: assume
		// someone is there, so a quiet wall still asks for a touch.
		const near = !presence?.ok || presence.near;
		// one frame behind the touches: invisible, and it needs this frame's `touching`
		touch.setInvite(invite.update(dt, touch.touching, near, wall));
		engine.frame({ dt, now: now / 1000, time, slots, phones, wall });

		fpsFrames++;
		fpsTime += dt;
		if (fpsTime >= 0.5) {
			stats.fps = Math.round(fpsFrames / fpsTime);
			fpsFrames = 0;
			fpsTime = 0;
		}
	});
	startWatchdog();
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
