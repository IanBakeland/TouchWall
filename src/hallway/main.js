// The hallway screen (hallway.html), from WindowsKinectProjects' WallDemoKinect: the touch wall's
// particle system (src/wall/engine.js), steered by people walking past instead of hands on the wall.
//   Kinect bodies, webcam or simulator (tracking.js) + mouse -> people.js (wind / gather)
//   -> webgpu.js (engine.js + network.js), or webgl.js on GPUs without WebGPU: each loads its own
//      three.js build, so only the chosen one is fetched
//   -> sound.js, overlay.js (debug view), the shared watchdog
// URL: ?kinect=sim | camera | off | ws://host:8181 (default: the Kinect on Windows, else the webcam) ·
// ?camera=<part of its name> · ?points=N · ?gl=webgl (force the WebGL2 field) · ?debug

import { applyHallway, AMBIENT_SLOT, CFG, MAX_PEOPLE, MOUSE_SLOT } from './config.js';
import { concepts, field, reveal } from '../shared/config.js';
import { frameDrawn, ready, recover, startWatchdog } from '../shared/watchdog.js';
import { createPeople } from './people.js';
import { createTracking } from './tracking.js';
import { createSound } from './sound.js';
import { drawOverlay, resizeOverlay } from './overlay.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('gl');
const ui = { panel: document.getElementById('panel'), stats: document.getElementById('stats'), msg: document.getElementById('msg') };
const setMsg = (s) => { ui.msg.textContent = s; };

const pointsParam = Math.floor(Number(params.get('points')));
const count = pointsParam > 0 ? pointsParam : field.numPoints;
applyHallway({ concepts, reveal }, count);
const restarts = Number(params.get('restarts')) || 0;

// A watchdog restart continues where the old page stopped: the same moment in the flow, debug view,
// panel and simulator (saved every second, as WallDemoKinect did).
const STATE_KEY = 'touchwall_hallway_state';
const saved = loadState();
CFG.debug = saved.debug || params.has('debug');
if (saved.panelHidden) ui.panel.classList.add('hidden');
const tracking = createTracking(params);
if (saved.sim && !tracking.sim && params.get('kinect') !== 'off') tracking.simulate(true);
const people = createPeople(CFG);
let sound = null; // null until sound.json is loaded, or if it could not be
let frozen = false; // Shift+W: stop drawing, so the watchdog has something to catch
let time = Number(params.get('t')) || saved.time;

// The stored JSON may be anything (an old version, edited by hand): every field is checked.
function loadState() {
	try {
		const s = JSON.parse(localStorage.getItem(STATE_KEY) ?? '{}');
		return {
			time: Number.isFinite(s.time) ? s.time : 0,
			debug: s.debug === true, panelHidden: s.panelHidden === true, sim: s.sim === true,
		};
	} catch {
		return { time: 0, debug: false, panelHidden: false, sim: false };
	}
}
function saveState() {
	const state = { time, debug: CFG.debug, panelHidden: ui.panel.classList.contains('hidden'), sim: tracking.sim };
	try {
		localStorage.setItem(STATE_KEY, JSON.stringify(state));
	} catch {
		// storage full or disabled: the wall keeps running, it only forgets
	}
}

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
		// the desktop app's watchdog notices the stalled loop itself; in a browser it only watches the
		// GPU (watchdog.js), so restart the way WallDemoKinect's watchdog did there after 3.5 s
		if (!window.touchwallApp) setTimeout(() => recover('render loop frozen (Shift+W)'), 3500);
		return;
	}
	if (e.key === 'K' && e.shiftKey) {
		tracking.simulate(!tracking.sim);
		setMsg(tracking.sim ? 'Kinect simulator on: people walk past and stop.' : 'Kinect simulator off.');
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
		// isFallbackAdapter moved into adapter.info in newer Chromium: check both
		return !adapter || adapter.isFallbackAdapter || adapter.info?.isFallbackAdapter ? 'webgl' : 'webgpu';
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

async function init() {
	setMsg('Loading photos…');
	backend = await pickBackend();
	const [system, loadedSound] = await Promise.all([
		backend === 'webgpu'
			? import('./webgpu.js').then((m) => m.createField({ canvas, count }))
			: import('./webgl.js').then((m) => m.createParticles({
				canvas, count, onDeviceLost: (info) => recover(`webgl-device-lost: ${info.message}`),
			})),
		// the wall runs without sound rather than not at all
		createSound().catch((err) => { console.warn('No sound:', err); return null; }),
	]);
	sound = loadedSound;
	setMsg('');
	window.hallway = { CFG, people, tracking, system, sound }; // live tuning in the DevTools console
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
		if (tracking.fresh(now)) {
			for (const b of tracking.bodies) {
				if (b.slot >= MOUSE_SLOT) continue;
				const s = pool[samples.length];
				// Kinect camera space: x grows to the sensor's left = the right of someone facing the wall
				s.slot = b.slot; s.t = tracking.t; s.x = (CFG.kinect.mirror ? -1 : 1) * b.p[0]; s.z = b.p[2];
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
		drawOverlay(system, people, tracking);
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
	setInterval(saveState, 1000);
}

// ─── Info panel ─────────────────────────────────────────────────────────────
function inputStatus() {
	if (tracking.sim) return 'simulator';
	if (tracking.error) return 'Kinect runtime missing';
	const camera = tracking.status === 'camera';
	if (tracking.fresh(performance.now())) return `${camera ? `webcam ${tracking.detail} · ` : ''}${tracking.fps.toFixed(0)} fps`;
	if (tracking.status === 'connected') return tracking.available ? 'Kinect · nobody in view' : 'bridge ok · no Kinect plugged in';
	if (tracking.status === 'connecting') return 'connecting to the Kinect bridge…';
	return tracking.status;
}

function updateStats(system, fps) {
	const seen = people.slots.filter((s, i) => s.seen && i !== AMBIENT_SLOT);
	const walking = seen.filter((s) => s.wind > 0.5).length, standing = seen.filter((s) => s.gather > 0).length;
	ui.stats.textContent =
		`fps        ${fps.toFixed(0)}\n` +
		`particles  ${(system.count / 1000).toFixed(0)}k · ${system.backend}\n` +
		`input      ${inputStatus()}\n` +
		`people     ${seen.length} · ${walking} walking · ${standing} standing\n` +
		`sound      ${!sound ? 'none (see console)' : sound.state === 'off' ? 'click or press a key' : sound.state}\n` +
		`watchdog   ${restarts ? `active (${restarts}× recovered)` : 'active'}`;
}
