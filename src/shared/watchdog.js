// Watchdog layer 1, inside the page (layers 2 and 3 are electron/main.js). A wall that runs for days
// will meet a GPU reset, a stalled loop or a slow leak; this notices it from the inside and asks for a
// fresh start. In the desktop app that is a seamless swap to a new window; in a plain browser a reload,
// and there only for a lost GPU device: a browser pauses drawing in a covered or background window
// without saying so, which the loop checks below would take for a freeze.
// Ported from WindowsKinectProjects (WallDemoKinect/src/watchdog.js).
//   - the WebGPU device is lost or the page failed to start        -> recover()
//   - the render loop drew nothing for 3.5 s                         -> recover
//   - under 3 frames per second for 8 seconds in a row               -> recover
//   - JS heap above 88 % of its limit (restart before it crashes)    -> recover
// Once a second it sends a heartbeat to the app while the loop runs; when the whole page freezes the
// heartbeats stop and the app restarts it from outside.

const app = window.touchwallApp; // electron/preload.cjs; undefined in a browser
const restarts = Number(new URLSearchParams(location.search).get('restarts')) || 0;
let lastFrame = performance.now();
let frames = 0;
let started = false;
let readySent = false;
let recovering = false;

// Call once per animation frame (every frame, also while a setup screen covers the wall).
export function frameDrawn() {
	lastFrame = performance.now();
	frames++;
}

// Call when the page shows what it should (the replacement window is swapped in on this).
export function ready() {
	if (readySent) return;
	readySent = true;
	app?.ready();
}

export function recover(reason) {
	if (recovering) return;
	recovering = true;
	console.error(`watchdog: ${reason}`);
	if (app) {
		app.log('warn', `recovering: ${reason}`);
		app.restart(reason);
	} else {
		const next = new URL(location.href);
		next.searchParams.set('restarts', String(restarts + 1));
		setTimeout(() => location.replace(next.href), 2000); // time to read the message
	}
}

// Start the checks once the render loop runs (before that the app's startup timeout watches).
export function startWatchdog() {
	if (started) return;
	started = true;
	lastFrame = performance.now();
	addEventListener('error', (e) => app?.log('error', `uncaught: ${e.message}`));
	addEventListener('unhandledrejection', (e) => app?.log('error', `unhandled rejection: ${String(e.reason)}`));
	let lowFps = 0;
	let counted = { frames, time: performance.now() };
	// a timer, not requestAnimationFrame: it has to run when the loop has stopped
	setInterval(() => {
		if (recovering || !app) return; // the checks below only in the desktop app (see top)
		const now = performance.now();
		// a hidden tab or a minimised window draws nothing on purpose: not a stall
		if (document.hidden) {
			lastFrame = now;
			counted = { frames, time: now };
			return app.heartbeat();
		}
		if (now - lastFrame > 3500) return recover(`render loop stalled ${Math.round(now - lastFrame)} ms`);
		const fps = ((frames - counted.frames) * 1000) / Math.max(1, now - counted.time);
		counted = { frames, time: now };
		lowFps = fps < 3 ? lowFps + 1 : 0;
		if (lowFps >= 8) return recover('under 3 fps for 8 s');
		const mem = performance.memory; // Chromium only
		if (mem?.jsHeapSizeLimit > 0 && mem.usedJSHeapSize / mem.jsHeapSizeLimit > 0.88) return recover('memory almost full');
		app.heartbeat();
	}, 1000);
}
