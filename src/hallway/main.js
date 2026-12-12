// The hallway screen (hallway.html), from WindowsKinectProjects' WallDemoKinect: the touch wall's
// particle system (src/wall/engine.js), steered by people walking past instead of hands on the wall.
//   Kinect bodies, webcam or simulator (kinect.js) + mouse -> people.js (wind / gather)
//   -> network.js (hand data) -> engine.js (WebGPU), or webgl.js on GPUs without WebGPU
//   -> sound.js, overlay.js (debug view), the shared watchdog
// URL: ?kinect=sim | camera | ws://host:8181 · ?points=N · ?gl=webgl (force the WebGL2 field) · ?debug

import * as THREE from 'three/webgpu';

import { applyHallway, AMBIENT_SLOT, CFG, MAX_PEOPLE, MOUSE_SLOT } from './config.js';
import { concepts, field, reveal, touch as touchConfig } from '../shared/config.js';
import { frameDrawn, ready, recover, startWatchdog } from '../shared/watchdog.js';
import { createPeople } from './people.js';
import { createKinect } from './kinect.js';
import { createSound } from './sound.js';
import { drawOverlay, resizeOverlay } from './overlay.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('gl');
const ui = { panel: document.getElementById('panel'), stats: document.getElementById('stats'), msg: document.getElementById('msg') };
const setMsg = (s) => { ui.msg.textContent = s; };

applyHallway({ concepts, reveal });
CFG.debug = params.has('debug');
const kinect = createKinect(params);
const people = createPeople(CFG);
let sound = null; // null until sound.json is loaded, or if it could not be
let frozen = false; // Shift+W: stop drawing, so the watchdog has something to catch
const pointsParam = Math.floor(Number(params.get('points')));
const count = pointsParam > 0 ? pointsParam : field.numPoints;

// ─── Mouse: drag on the wall to test without a Kinect (moving = wind, holding still = gather) ─
// Only while the button is down, so a cursor left on the wall screen never gathers material.
const mouse = { down: false, u: 0.5 };
canvas.addEventListener('pointerdown', (e) => { mouse.down = true; mouse.u = e.clientX / innerWidth; });
canvas.addEventListener('pointermove', (e) => { mouse.u = e.clientX / innerWidth; });
addEventListener('pointerup', () => { mouse.down = false; });
canvas.addEventListener('pointerleave', () => { mouse.down = false; });

addEventListener('keydown', (e) => {
	// a browser only allows audio after a click or key press (the desktop app at once): any key starts it
	if (sound) {
		if (e.key.toLowerCase() === 's' && sound.state !== 'off') sound.toggle();
		sound.start();
	}
	if (e.key === 'W' && e.shiftKey) {
		setMsg('Simulating a frozen page: the watchdog will restart it…');
		frozen = true;
		return;
	}
	if (e.key === 'K' && e.shiftKey) {
		kinect.simulate(!kinect.sim);
		setMsg(kinect.sim ? 'Kinect simulator on: people walk past and stop.' : 'Kinect simulator off.');
		return;
	}
	const key = e.key.toLowerCase();
	if (key === 'd') CFG.debug = !CFG.debug;
	if (key === 'h') ui.panel.classList.toggle('hidden');
	if (key === 'f') {
		if (document.fullscreenElement) document.exitFullscreen();
		else document.documentElement.requestFullscreen().catch(() => {});
	}
});

// WebGPU when the GPU really has it, otherwise the WebGL2 field. Older GPUs (an Intel HD 4000 has no
// Direct3D 12 or Vulkan driver) get no WebGPU adapter, or only Chromium's CPU fallback, which is far too
// slow. ?gl=webgl (the desktop app after a failed WebGPU start) forces WebGL2.
async function pickBackend() {
	if (params.get('gl') === 'webgl' || !navigator.gpu) return 'webgl';
	try {
		const adapter = await navigator.gpu.requestAdapter();
		return !adapter || adapter.info?.isFallbackAdapter ? 'webgl' : 'webgpu';
	} catch {
		return 'webgl';
	}
}

let backend = null;
init().catch((err) => {
	console.error(err);
	setMsg(`Could not start: ${err.message}`);
	// the desktop app restarts on WebGL2 after a failed WebGPU start (electron/main.js), and with fewer
	// particles after repeated GPU failures; a browser reloads (watchdog.js)
	setTimeout(() => recover(`${backend === 'webgpu' ? 'webgpu' : 'gpu'}-init-failed: ${err.message}`), 3000);
});

// The touch wall's field through createEngine(), with the hallway's own hand data.
async function createWebGPUField() {
	const [{ createEngine }, { createNetwork }] = await Promise.all([import('../wall/engine.js'), import('./network.js')]);
	const renderer = new THREE.WebGPURenderer({ canvas, antialias: false });
	await renderer.init();
	if (!renderer.backend.isWebGPUBackend) throw new Error('WebGPU could not start (the field needs WGSL compute)');
	// TouchDesigner shows the computed values as they are: no tone mapping, no sRGB encode.
	renderer.toneMapping = THREE.NoToneMapping;
	renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
	renderer.setClearColor(0x000000, 1);
	renderer.onDeviceLost = (info) => recover(`webgpu-device-lost: ${info.message}`);
	const engine = await createEngine({ renderer, count, network: createNetwork });
	const wall = { x: field.wallSizeX, y: field.wallSizeY };
	// people.js slots as touch slots, written in place: no allocation in the render loop. A walker has
	// strength 0 (no room in the web, no material), only a wake (network.js).
	const slots = Array.from({ length: MAX_PEOPLE }, () => ({ x: 0, y: 0, s: 0, r: touchConfig.radius, vx: 0, vy: 0, wind: 0 }));

	return {
		renderer, wall, count, backend: 'WebGPU',
		resize() {
			wall.x = field.wallSizeX;
			wall.y = wall.x * innerHeight / innerWidth; // the width stays, the height follows the window
			renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
			renderer.setSize(innerWidth, innerHeight);
			const size = renderer.getDrawingBufferSize(new THREE.Vector2());
			engine.resize(size.x, size.y, wall);
		},
		render(dt, time, persons) {
			persons.forEach((p, k) => {
				const s = slots[k];
				s.x = p.x;
				s.y = p.y;
				s.s = p.gather;
				s.vx = p.vx;
				s.wind = p.wind;
			});
			engine.frame({ dt, now: performance.now() / 1000, time, slots, phones: [], wall });
		},
		// wall position (m) -> CSS pixels, for the debug overlay (the field is flat at z ≈ 0)
		toScreen: (x, y) => [(x / wall.x + 0.5) * innerWidth, (0.5 - y / wall.y) * innerHeight],
	};
}

async function init() {
	setMsg('Loading photos…');
	backend = await pickBackend();
	const [system, loadedSound] = await Promise.all([
		backend === 'webgpu'
			? createWebGPUField()
			: import('./webgl.js').then((m) => m.createParticles({
				canvas, count, onDeviceLost: (info) => recover(`webgl-device-lost: ${info.message}`),
			})),
		// the wall runs without sound rather than not at all
		createSound().catch((err) => { console.warn('No sound:', err); return null; }),
	]);
	sound = loadedSound;
	setMsg('');
	window.hallway = { CFG, people, kinect, system, sound }; // live tuning in the DevTools console
	if (sound) {
		sound.start();
		addEventListener('pointerdown', () => sound.start());
	}

	const resize = () => { system.resize(); resizeOverlay(); };
	addEventListener('resize', resize);
	resize();

	// Samples handed to people.js, reused every frame: no allocation in the render loop.
	const pool = Array.from({ length: MAX_PEOPLE }, () => ({ slot: 0, t: 0, x: 0, z: 0 }));
	const samples = [];
	let time = Number(params.get('t')) || 0;
	let last = performance.now(), lastStats = 0, statFrames = 0, fps = 0, frames = 0;

	system.renderer.setAnimationLoop(() => {
		if (frozen) return;
		frameDrawn();
		if (++frames >= 2) ready(); // the second frame proves the GPU really draws (the first compiles)
		const now = performance.now();
		// Capped: after a hitch, one huge step would make the fades jump. The shader clamps its spring step further.
		const dt = Math.min(Math.max((now - last) / 1000, 0), 0.1);
		last = now;
		time = (time + dt * field.flowSpeed) % 10000; // loops like TouchDesigner's speed_time

		samples.length = 0;
		if (kinect.fresh(now)) {
			for (const b of kinect.bodies) {
				if (b.slot >= MOUSE_SLOT) continue;
				const s = pool[samples.length];
				// Kinect camera space: x grows to the sensor's left = the right of someone facing the wall
				s.slot = b.slot; s.t = kinect.t; s.x = (CFG.kinect.mirror ? -1 : 1) * b.p[0]; s.z = b.p[2];
				samples.push(s);
			}
		}
		if (mouse.down) {
			const s = pool[samples.length];
			s.slot = MOUSE_SLOT; s.t = now / 1000; s.x = (mouse.u - 0.5) * CFG.kinect.width; s.z = 2;
			samples.push(s);
		}
		people.update(dt, samples, system.wall.x);

		system.render(dt, time, people.slots);
		if (sound) sound.update(dt, people.slots, system.wall);
		drawOverlay(system, people, kinect);
		statFrames++;
		// frames counted over the interval: an average of 1/dt would overstate it when frame times vary
		if (now - lastStats > 500) {
			fps = statFrames * 1000 / (now - lastStats);
			statFrames = 0;
			lastStats = now;
			updateStats(system, fps);
		}
	});
	startWatchdog();
}

// ─── Info panel ─────────────────────────────────────────────────────────────
function kinectStatus() {
	if (kinect.sim) return 'simulator';
	if (kinect.error) return 'Kinect runtime missing';
	if (kinect.fresh(performance.now())) return `${kinect.fps.toFixed(0)} fps`;
	if (kinect.status === 'connected') return kinect.available ? 'connected · nobody in view' : 'bridge ok · no Kinect plugged in';
	if (kinect.status === 'connecting') return 'connecting to the bridge…';
	if (kinect.status === 'no-bridge') return 'no bridge (?kinect=…)';
	return kinect.status;
}

function updateStats(system, fps) {
	const seen = people.slots.filter((s, i) => s.seen && i !== AMBIENT_SLOT);
	const walking = seen.filter((s) => s.wind > 0.5).length, standing = seen.filter((s) => s.gather > 0).length;
	ui.stats.textContent =
		`fps        ${fps.toFixed(0)}\n` +
		`particles  ${(system.count / 1000).toFixed(0)}k · ${system.backend}\n` +
		`kinect     ${kinectStatus()}\n` +
		`people     ${seen.length} · ${walking} walking · ${standing} standing\n` +
		`sound      ${!sound ? 'none (see console)' : sound.state === 'off' ? 'click or press a key' : sound.state}`;
}
