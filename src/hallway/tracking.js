// ─── Tracking: where the people are, whatever sees them ─────────────────────
// One interface for the hallway (main.js, overlay.js), three providers behind it:
//   tracking/kinect.js   Windows: the Kinect v2 through its bridge (kinect-bridge/), ws://127.0.0.1:8181
//   tracking/camera.js   macOS (and anywhere with ?kinect=camera): a webcam + MediaPipe
//   tracking/sim.js      ?kinect=sim or Shift+K: simulated people, to test without either
// Without ?kinect the platform decides: the Kinect on Windows, the webcam elsewhere (macOS has no Kinect SDK,
// so it never tries one). ?kinect=ws://<ip>:8181 uses another PC's bridge, ?kinect=off no sensor at all
// (the mouse and the ambient visitor only), ?camera=<part of its name> picks a webcam.
//
// Every provider sends the Kinect bridge's messages (docs/hallway.md, Bridge messages) to handle(), so the
// interface is the same for all: bodies [{ slot, id, p: [x, y, z] (m, Kinect camera space), uv }], t (s,
// the sensor's clock), fresh(now), ir (debug image), status. The real providers load only when chosen:
// MediaPipe (~22 MB) is never fetched on Windows, the Kinect client never on macOS. While the simulator runs, the
// real provider is stopped: no camera or detector works for nothing.

import { startSim } from './tracking/sim.js';

// ?kinect= and the platform -> { kind: 'kinect' | 'camera' | 'sim' | 'off', url }. Pure, for the tests.
export function pickSource(param, platform) {
	if (param === 'sim' || param === 'camera' || param === 'off') return { kind: param };
	if (param?.startsWith('ws://') || param?.startsWith('wss://')) return { kind: 'kinect', url: param };
	return /^win/i.test(platform ?? '') ? { kind: 'kinect', url: 'ws://127.0.0.1:8181' } : { kind: 'camera' };
}

export function createTracking(params) {
	const k = {
		status: 'off',       // off · connecting · connected (Kinect) · camera · or what went wrong
		detail: '',          // the camera's name
		available: false,    // a sensor is there (the bridge has a Kinect, the camera is open)
		error: null,         // e.g. the Kinect runtime is not installed
		bodies: [],          // [{ slot, id, p: [x, y, z] (m, camera space), uv: [u, v] (0..1 in the IR image) | null }]
		t: 0,                // sensor timestamp of the last frame (s)
		ir: null,            // { w, h, data: Uint8Array } infrared brightness per pixel, only while the debug view asks
		lastFrame: 0, fps: 0,
		sim: false,
	};
	let frames = 0, fpsT = performance.now(), wantPreview = false;
	let real = null;       // Promise of the platform's provider { send, stop }, null while stopped
	let simulator = null;
	const source = pickSource(params.get('kinect'), navigator.userAgentData?.platform ?? navigator.platform);

	function handle(m) {
		if (m.type === 'hello') {
			k.available = !!m.available; k.error = m.error || null;
		} else if (m.type === 'frame') {
			k.available = m.available !== false;
			k.bodies = m.bodies || [];
			k.t = m.t;
			const now = performance.now();
			k.lastFrame = now;
			frames++;
			if (now - fpsT > 1000) { k.fps = frames * 1000 / (now - fpsT); frames = 0; fpsT = now; }
		} else if (m.type === 'ir') {
			// the simulator and the camera hand over their pixels directly; the bridge sends base64
			let data = m.pixels;
			if (!data) {
				const bin = atob(m.data);
				data = k.ir && k.ir.data.length === bin.length ? k.ir.data : new Uint8Array(bin.length);
				for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
			}
			k.ir = { w: m.w, h: m.h, data };
		}
	}
	const io = { handle, setStatus: (status, detail = '') => { k.status = status; k.detail = detail; } };

	function startReal() {
		if (source.kind === 'kinect') real = import('./tracking/kinect.js').then((m) => m.startKinect(source.url, io));
		else if (source.kind === 'camera') {
			real = import('./tracking/camera.js').then((m) => m.startCamera(io, { camera: params.get('camera') ?? '' }));
		} else return;
		real.then((p) => p.send({ cmd: 'preview', on: wantPreview }))
			.catch((err) => { console.error(err); io.setStatus(`input failed: ${err.message}`); });
	}
	function stopReal() {
		real?.then((p) => p.stop(), () => {});
		real = null;
		k.status = 'off';
	}

	k.fresh = (now) => now - k.lastFrame < 500;
	// the bridge only reads and sends the infrared image while someone looks at the debug view
	k.setPreview = (on) => {
		if (on === wantPreview) return;
		wantPreview = on;
		if (!on) k.ir = null;
		simulator?.send({ cmd: 'preview', on });
		real?.then((p) => p.send({ cmd: 'preview', on }), () => {});
	};
	k.simulate = (on) => {
		if (on === k.sim) return;
		k.sim = on;
		k.bodies = []; k.ir = null; k.lastFrame = 0;
		if (on) {
			stopReal();
			k.available = true; k.error = null;
			simulator = startSim(io);
			simulator.send({ cmd: 'preview', on: wantPreview });
		} else {
			simulator?.stop();
			simulator = null;
			startReal();
		}
	};
	// the page is closing (or swapped by the watchdog): give the camera back at once
	addEventListener('pagehide', () => {
		simulator?.stop();
		stopReal();
	});

	if (source.kind === 'sim') k.simulate(true);
	else startReal();
	return k;
}
