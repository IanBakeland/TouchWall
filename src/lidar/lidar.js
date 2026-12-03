// ─── LiDAR input ─────────────────────────────────────────────────────────────
// The browser end of the lidar: the connection to the bridge (bridge/server.py, through the
// /lidar proxy) and the saved wall calibration. The processing itself is pipeline.js.
//
//   bridge SSE (10 Hz) -> pipeline.js -> `touches`: [{ id, x, y }], 0..1 across / down the image
//
// That normalised list is the only thing the particle wall gets (main.js passes it to
// src/wall/touch.js). This module never touches Three.js, and the wall never sees lidar
// millimetres, so either side can be tested or replaced on its own.
//
// One revolution takes well under a millisecond to process (a few hundred points, a few
// dozen in front of the wall), so it runs on the main thread between frames; a Worker would
// only add copying.

import { createPipeline } from './pipeline.js';

const STALE_MS = 1000;   // no revolution for this long while connected = the sensor stalled
const RETRY_MS = 2000;   // reconnect delay, same rhythm as the bridge's own retries
const STORAGE_KEY = 'touchwall.lidar';

// base = URL prefix of the bridge routes; onFrame() is called after every change
export function createLidar({ base = 'lidar/', onFrame = () => {} } = {}) {
	const view = { rotate: 0, mirror: false }; // how the lidar hangs (operator settings, saved)
	const pipeline = createPipeline();
	let settingsLoaded = false;
	let frame = null;    // last revolution: { points, touches, ignored, tracked }
	let touches = [];    // the output: confirmed touches on the image
	let lastScan = 0;
	const revs = [];     // timestamps of the last second of revolutions -> Hz
	const status = { state: 'connecting', message: 'Connecting to the LiDAR bridge…', hz: 0, port: '', fw: '' };

	function setStatus(state, message) {
		status.state = state;
		status.message = message;
		if (state !== 'ok') status.hz = 0;
	}

	// Sensor gone or stalled: nothing may stay pressed on the wall.
	function lose() {
		frame = null;
		touches = [];
		pipeline.reset();
		onFrame();
	}

	// ─── Connection ───
	let source = null;
	function connect() {
		source = new EventSource(`${base}scan`);
		source.onmessage = (e) => handle(JSON.parse(e.data));
		source.onerror = () => {
			setStatus('offline', 'No connection to the LiDAR bridge. Retrying…');
			lose();
			// A dropped connection makes EventSource retry by itself, but an HTTP error (the proxy
			// answers 502 while the bridge restarts) closes it for good: reconnect ourselves.
			if (source.readyState === EventSource.CLOSED) setTimeout(connect, RETRY_MS);
		};
	}
	connect();

	// A bridge that is connected but silent (USB hiccup, motor stalled) sends no error at first.
	setInterval(() => {
		if (status.state === 'ok' && performance.now() - lastScan > STALE_MS) {
			setStatus('stalled', 'The LiDAR stopped sending data.');
			lose();
		}
	}, 250);

	function handle(m) {
		if (m.error) {
			setStatus('error', m.error);
			lose();
			return;
		}
		const now = performance.now();
		lastScan = now;
		revs.push(now);
		while (now - revs[0] >= 1000) revs.shift();
		setStatus('ok', '');
		Object.assign(status, { hz: revs.length, port: m.port, fw: m.fw });
		if (!settingsLoaded) loadSettings();

		const out = pipeline.step(m.a, m.d, view);
		frame = out.frame;
		touches = out.touches;
		if (out.calibrated) saveSettings();
		onFrame();
	}

	// ─── Saved settings ───
	// Kept in two places: bridge/calibration.json (survives a new browser profile) and
	// localStorage (works while the bridge is unreachable). The pipeline validates the corners,
	// so a hand-edited or broken file simply means "not calibrated".
	let loading = false;
	async function loadSettings() {
		if (loading) return;
		loading = true;
		let saved = null;
		let fromFile = false;
		try {
			const res = await fetch(`${base}calibration`, { cache: 'no-store' });
			const file = res.ok ? await res.json() : null;
			if (file?.corners) {
				saved = file;
				fromFile = true;
			}
		} catch {
			// bridge unreachable: fall back to this browser's copy
		}
		if (!saved) {
			try {
				saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
			} catch {
				saved = null;
			}
		}
		// An operator may already have started calibrating before this arrived: theirs wins.
		if (saved && typeof saved === 'object' && !pipeline.calibrating && !pipeline.zone) {
			if (Number.isFinite(saved.rotate)) view.rotate = ((Math.round(saved.rotate) % 360) + 360) % 360;
			if (typeof saved.mirror === 'boolean') view.mirror = saved.mirror;
			settingsLoaded = true;
			if (pipeline.setCorners(saved.corners) && !fromFile) saveSettings(); // restore the file
		}
		settingsLoaded = true;
		onFrame();
	}

	function saveSettings() {
		// Before the saved settings are in, saving would overwrite them with defaults.
		if (!settingsLoaded) return;
		const text = JSON.stringify({ version: 1, ...view, corners: pipeline.corners, savedAt: new Date().toISOString() });
		try {
			localStorage.setItem(STORAGE_KEY, text);
		} catch {
			// storage disabled: the file on the bridge still has it
		}
		fetch(`${base}calibration`, { method: 'PUT', body: text, headers: { 'Content-Type': 'application/json' } })
			.catch(() => console.warn('LiDAR calibration not saved on the bridge (offline); kept in this browser'));
	}

	return {
		view,
		status,
		get frame() { return frame; },
		get touches() { return touches; },
		get learning() { return pipeline.learning; },
		get ready() { return settingsLoaded; },
		get calibrated() { return !!pipeline.zone; },
		get corners() { return pipeline.corners; },
		get calibrating() { return pipeline.calibrating; },
		get calibStep() { return pipeline.calibStep; },
		get calibProgress() { return pipeline.calibProgress; },
		get calibError() { return pipeline.calibError; },

		startCalibration() {
			pipeline.startCalibration();
			touches = [];
			onFrame();
		},
		cancelCalibration() {
			pipeline.cancelCalibration();
			onFrame();
		},
		relearn() {
			pipeline.relearn();
			touches = [];
			onFrame();
		},
		// Rotate and mirror only change how the scan is drawn and what counts as "below the
		// lidar"; the calibration lives in the raw lidar frame, so it stays valid.
		rotate(deg) {
			view.rotate = (((view.rotate + deg) % 360) + 360) % 360;
			saveSettings();
			onFrame();
		},
		toggleMirror() {
			view.mirror = !view.mirror;
			saveSettings();
			onFrame();
		},
	};
}
