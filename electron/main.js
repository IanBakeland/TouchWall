// ─── TouchWall desktop app: Electron main process ───────────────────────────────────────────
// One main process, three apps (package.json "build", README "Desktop apps"):
//   wall     the touch wall (index.html) with the LiDAR bridge inside the app
//   portal   the LED portal (portal.html), phones only
//   hallway  the hallway screen (hallway.html), people walking past; on Windows it starts the
//            Kinect bridge (kinect-bridge/) and keeps it running
// The app is a kiosk that runs for days. This file keeps it alive:
//   - serves the built pages (dist/) and the LiDAR bridge on 127.0.0.1, so the page works offline,
//     WebGPU gets a secure origin and no firewall prompt appears
//   - layers 2 and 3 of the watchdog (layer 1 is src/shared/watchdog.js in the page): it watches the
//     page's heartbeat and Chromium's crash events, and restarts by preparing a hidden replacement
//     window that is only shown once it has drawn, so the wall never goes blank
//   - keeps the screen awake, starts full screen, allows one instance only
// Ported from WindowsKinectProjects (WallDemoKinect/main.js), same watchdog design.

import { app, BrowserWindow, ipcMain, powerSaveBlocker, session, systemPreferences } from 'electron';
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url)); // the app folder (inside app.asar when installed)
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;

// which app: baked into package.json by the portal and hallway builds (extraMetadata), --app= in development
const APPS = {
	wall: { name: 'TouchWall', page: 'index.html', port: 4180, title: 'TouchWall · A@W Materiaalmuur' },
	portal: { name: 'TouchWall LED Portal', page: 'portal.html', port: 4190, title: 'TouchWall · A@W LED portal' },
	hallway: { name: 'TouchWall Hallway', page: 'hallway.html', port: 4200, title: 'TouchWall · A@W hallway' },
};
const wanted = arg('app') ?? pkg.touchwallApp;
const MODE = Object.hasOwn(APPS, wanted ?? '') ? wanted : 'wall';
const APP = APPS[MODE];

// Its own user folder (settings, calibration, logs, the page's localStorage), also with `electron .`
app.setName(APP.name);
app.setPath('userData', join(app.getPath('appData'), APP.name));

// ─── Watchdog settings and state (as WallDemoKinect) ──────────────────────────────────────────
const WATCHDOG = {
	checkMs: 1500,           // how often the main process checks the page
	heartbeatTimeoutMs: 6500, // no heartbeat for this long: the page is frozen
	startupGraceMs: 60000,   // first heartbeat after loading ~200 photos and compiling the shaders
	swapTimeoutMs: 20000,    // show a replacement window after this long even if it is not ready
	cooldownMs: 2500,        // between two restarts
};
const state = { lastHeartbeat: 0, createdAt: 0, alive: false, restarting: false, lastRestart: 0, restarts: 0 };
let active = null;       // the window on screen
let replacement = null;  // the hidden window that will take over
let quitting = false;

// ─── Log: console and a file in the user folder, so a problem at the fair can be read later ───
const LOG_DIR = join(app.getPath('userData'), 'logs');
mkdirSync(LOG_DIR, { recursive: true });
function log(level, msg, meta) {
	const line = `[${new Date().toISOString()}] [${level.toUpperCase()}] ${msg}${meta ? ` ${JSON.stringify(meta)}` : ''}`;
	console.log(line);
	try {
		appendFileSync(join(LOG_DIR, 'watchdog.log'), `${line}\n`);
	} catch {
		// disk full or locked: keep running
	}
}

// ─── Settings: settings.json in the user folder, created on the first start ─────────────────────
// room        the fixed room code of a printed QR code; empty = the page makes one and keeps it.
//             Never in the build: the release is public (README, Phones online).
// lidar       wall only: "" auto-detect, "fake", "off", or a serial port (/dev/cu.usbserial-…, COM3)
// sensor      wall only, the ESP32 distance sensor: "" auto-detect, "off", or a serial port
// input       wall only: "lidar" or "mouse"
// kinect      hallway only: "" by platform (Windows: the Kinect on this PC, the app starts its bridge;
//             macOS: the webcam), "camera", "sim", "off", or ws://<ip>:8181 (start-bridge-for-other-computer.bat)
// points      hallway only: particles, 0 = the wall's 400 000 (a slow GPU: 250000)
// webgl       hallway only: true = the WebGL2 field even where WebGPU works
// fullscreen  start full screen (F toggles it)
const SETTINGS_FILE = join(app.getPath('userData'), 'settings.json');
const DEFAULTS = {
	wall: { room: '', lidar: '', sensor: '', input: 'lidar', fullscreen: true },
	portal: { room: '', fullscreen: true },
	hallway: { kinect: '', points: 0, webgl: false, fullscreen: true },
}[MODE];
function readSettings() {
	let saved = {};
	try {
		saved = JSON.parse(readFileSync(SETTINGS_FILE, 'utf8'));
	} catch {
		writeFileSync(SETTINGS_FILE, `${JSON.stringify(DEFAULTS, null, '\t')}\n`);
	}
	const s = { ...DEFAULTS, ...saved };
	// command line wins (development, a shortcut with arguments)
	for (const key of Object.keys(DEFAULTS)) if (arg(key) !== null) s[key] = arg(key);
	s.fullscreen = s.fullscreen === true || s.fullscreen === 'true';
	if (MODE === 'hallway') {
		s.webgl = s.webgl === true || s.webgl === 'true';
		s.points = Math.max(0, Math.floor(Number(s.points)) || 0);
	}
	return s;
}
const settings = readSettings();

// ─── The local server: the built pages + the LiDAR bridge, on 127.0.0.1 only ─────────────────
const DIST = join(ROOT, 'dist');
const TYPES = {
	'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
	'.json': 'application/json', '.csv': 'text/csv; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
	'.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
	// the hallway's webcam test (MediaPipe): a module, and WebAssembly that compiles while it streams
	'.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm',
};

async function serveFile(req, res) {
	try {
		// throws on a malformed %-escape: answered with 404 below, like a missing file
		const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
		// normalize() resolves ../ first, then the leading separators go: never outside dist/
		const file = join(DIST, normalize(path === '/' ? `/${APP.page}` : path).replace(/^([/\\]|\.\.)+/, ''));
		const body = await readFile(file);
		res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream' });
		res.end(body);
	} catch {
		res.writeHead(404).end('not found');
	}
}

async function startServer() {
	let bridge = null;
	if (MODE === 'wall' && settings.input !== 'mouse' && settings.lidar !== 'off') {
		const { createBridge } = await import('../bridge/server.js');
		bridge = createBridge({
			fake: settings.lidar === 'fake',
			device: settings.lidar === 'fake' ? '' : settings.lidar,
			sensor: settings.sensor,
			calibration: join(app.getPath('userData'), 'calibration.json'),
		});
		app.on('before-quit', bridge.stop);
	}
	const server = createServer((req, res) => {
		if (bridge) bridge.handle(req, res, () => serveFile(req, res));
		else serveFile(req, res);
	});
	// A fixed port keeps the page's origin, and so its localStorage (the kept room code), the same
	// on every start. Taken (another program, a second copy in development): try the next ones.
	for (let port = APP.port; port < APP.port + 10; port++) {
		const ok = await new Promise((resolve) => {
			server.once('error', () => resolve(false));
			server.listen(port, '127.0.0.1', () => resolve(true));
		});
		if (ok) {
			log('info', `serving ${MODE} on http://127.0.0.1:${port}/`, { lidar: bridge ? settings.lidar || 'auto' : 'off' });
			return port;
		}
	}
	throw new Error(`no free port from ${APP.port}`);
}

let origin = '';
function pageUrl() {
	const q = new URLSearchParams({ restarts: String(state.restarts) });
	if (settings.room) q.set('room', settings.room);
	if (MODE === 'wall' && settings.input === 'mouse') q.set('input', 'mouse');
	if (MODE === 'hallway') {
		// empty: the page picks by platform (src/hallway/tracking.js), the same ws://127.0.0.1:8181 on Windows
		if (settings.kinect) q.set('kinect', settings.kinect);
		if (gpu.points) q.set('points', String(gpu.points));
		if (gpu.webgl) q.set('gl', 'webgl');
	}
	return `${origin}/${APP.page}?${q}`;
}

// ─── Hallway: the GPU fallbacks and the Kinect bridge (from WallDemoKinect/main.js) ──────────
// After a failed WebGPU start the page runs its WebGL2 field until the app restarts; after two GPU
// failures in a row it gets fewer particles (measured: 400k ≈ 33 fps on an Apple M4, 150k ≈ 44 fps).
const gpu = { points: MODE === 'hallway' ? settings.points : 0, webgl: MODE === 'hallway' && settings.webgl, failures: 0 };
function gpuFallback(reason) {
	if (MODE !== 'hallway') return;
	if (reason.includes('webgpu-init-failed') && !gpu.webgl) {
		gpu.webgl = true;
		log('warn', 'WebGPU failed to start, falling back to WebGL2');
	}
	if (!reason.includes('gpu')) return; // webgpu-init-failed, webgpu-device-lost, gpu-process-gone…
	gpu.failures += 1;
	if (gpu.failures >= 2 && (gpu.points === 0 || gpu.points > 150000)) {
		gpu.points = 150000;
		log('warn', 'falling back to 150k particles after repeated GPU errors');
	}
}

// KinectBridge.exe (C#, kinect-bridge/, needs the Kinect for Windows runtime 2.0) on this PC, restarted
// when it stops. The page connects to it itself (kinect.js); the bridge sends to every client, so a
// replacement window just connects too.
const KINECT_PORT = 8181;
function startKinectBridge() {
	if (MODE !== 'hallway' || settings.kinect || process.platform !== 'win32' || quitting) return;
	// One bridge per PC: a second one could not take the port and would crash every 3 s. One already
	// running (start-bridge.bat, another copy of the app) serves this page too; look again later.
	const probe = connect(KINECT_PORT, '127.0.0.1');
	probe.once('connect', () => {
		probe.destroy();
		log('info', `a Kinect bridge already listens on ${KINECT_PORT}, using it`);
		setTimeout(startKinectBridge, 10000);
	});
	probe.once('error', () => spawnKinectBridge());
}
function spawnKinectBridge() {
	const exe = [
		join(process.resourcesPath ?? '', 'kinect-bridge', 'KinectBridge.exe'), // installed app
		join(ROOT, 'kinect-bridge', 'bin', 'KinectBridge.exe'), // development, after build.bat
	].find((p) => existsSync(p));
	if (!exe) return log('error', 'KinectBridge.exe not found (kinect-bridge\\build.bat)');
	const child = spawn(exe, ['--port', String(KINECT_PORT)], { cwd: dirname(exe), windowsHide: true });
	log('info', `KinectBridge started (pid ${child.pid})`);
	const out = (d) => String(d).split(/\r?\n/).filter(Boolean).forEach((l) => log('info', `[KinectBridge] ${l}`));
	child.stdout.on('data', out);
	child.stderr.on('data', out);
	child.on('error', (err) => log('error', `KinectBridge failed to start: ${err.message}`));
	child.on('exit', (code) => {
		if (quitting) return;
		log('warn', `KinectBridge stopped (code ${code}), restarting in 3 s`);
		setTimeout(startKinectBridge, 3000);
	});
	app.on('before-quit', () => child.kill());
}

// ─── Windows and the seamless swap (watchdog layer 3) ─────────────────────────────────────────
function createWindow({ show, bounds, fullscreen }) {
	const win = new BrowserWindow({
		...(bounds ?? { width: 1440, height: 900 }),
		fullscreen,
		show,
		backgroundColor: '#000000', // the wall is black: no white flash while a window loads
		autoHideMenuBar: true,
		title: APP.title,
		webPreferences: {
			preload: fileURLToPath(new URL('preload.cjs', import.meta.url)),
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false,
			backgroundThrottling: false, // a covered or unfocused window keeps drawing
		},
	});
	// The page never opens other windows or leaves the app's own origin.
	win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
	win.webContents.on('will-navigate', (e, url) => {
		if (!url.startsWith(origin)) e.preventDefault();
	});

	win.webContents.on('render-process-gone', (_e, details) => {
		if (win === active) restart(`render-process-gone:${details.reason}`);
	});
	win.webContents.on('unresponsive', () => {
		if (win === active) restart('window-unresponsive');
	});
	win.webContents.on('did-fail-load', (_e, code, description) => {
		if (win !== active) return;
		log('error', 'page failed to load', { code, description });
		setTimeout(() => !win.isDestroyed() && win.loadURL(pageUrl()), 1000);
	});
	// F11 toggles full screen everywhere (F is the page's own key); Escape leaves it
	win.webContents.on('before-input-event', (e, input) => {
		if (input.type !== 'keyDown') return;
		if (input.key === 'F11') {
			win.setFullScreen(!win.isFullScreen());
			e.preventDefault();
		}
	});
	win.on('closed', () => {
		// closed on purpose (X, Alt+F4, Cmd+Q): quit. A swap makes the new window active first.
		if (win === active && !quitting) app.quit();
		if (win === active) active = null;
		if (win === replacement) replacement = null;
	});
	win.loadURL(pageUrl());
	return win;
}

function restart(reason) {
	if (quitting || state.restarting) return;
	const now = Date.now();
	if (now - state.lastRestart < WATCHDOG.cooldownMs) return;
	state.restarting = true;
	state.lastRestart = now;
	state.restarts += 1;
	log('warn', `restart #${state.restarts}`, { reason });
	gpuFallback(reason);

	const old = active && !active.isDestroyed() ? active : null;
	const next = createWindow({ show: !old, bounds: old?.getBounds(), fullscreen: old ? old.isFullScreen() : settings.fullscreen });
	replacement = next;
	let done = false;
	const swap = (why) => {
		if (done || quitting) return;
		done = true;
		clearTimeout(timer);
		state.restarting = false;
		if (next.isDestroyed()) return;
		log('info', `swapping in the new window (${why})`);
		active = next;
		replacement = null;
		state.createdAt = Date.now();
		state.lastHeartbeat = Date.now();
		state.alive = false;
		next.show();
		next.focus();
		// the old one goes only once the new one is on screen
		if (old) setTimeout(() => !old.isDestroyed() && old.destroy(), 150);
	};
	const timer = setTimeout(() => swap('timeout'), WATCHDOG.swapTimeoutMs);
	next.swap = swap;
}

// ─── Watchdog layer 2: the main process watches the page ──────────────────────────────────────
function watch() {
	setInterval(() => {
		if (quitting || state.restarting) return;
		if (!active || active.isDestroyed()) return restart('no-window');
		const now = Date.now();
		if (!state.alive && now - state.createdAt > WATCHDOG.startupGraceMs) return restart('startup-timeout');
		if (state.alive && now - state.lastHeartbeat > WATCHDOG.heartbeatTimeoutMs) restart('heartbeat-timeout');
	}, WATCHDOG.checkMs);
}

const sender = (e) => BrowserWindow.fromWebContents(e.sender);
ipcMain.on('watchdog:heartbeat', (e) => {
	if (sender(e) !== active) return;
	state.lastHeartbeat = Date.now();
	state.alive = true;
});
ipcMain.on('watchdog:ready', (e) => {
	const win = sender(e);
	log('info', `page ready${state.restarts ? ` after restart #${state.restarts}` : ''}`);
	if (win && win === replacement) win.swap('ready');
	else if (win === active && !win.isVisible()) win.show();
});
ipcMain.on('watchdog:restart', (e, reason) => {
	if (sender(e) === active) restart(`page:${String(reason).slice(0, 200)}`);
});
ipcMain.on('watchdog:log', (_e, level, message) => log(String(level), `[page] ${String(message).slice(0, 2000)}`));

// ─── Start ────────────────────────────────────────────────────────────────────────────────────
// Stability on a GPU that runs for days, as WallDemoKinect
app.commandLine.appendSwitch('ignore-gpu-blocklist');
// the hallway's sound starts without a click: nobody clicks a hallway screen
if (MODE === 'hallway') app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

if (!app.requestSingleInstanceLock()) {
	app.quit(); // already running: the first copy comes to the front (below)
} else {
	app.on('second-instance', () => active?.focus());
	app.whenReady().then(async () => {
		// no camera, microphone, location…: only full screen, and the camera for the hallway's webcam
		// (?kinect=camera, and by default everywhere but Windows: src/hallway/tracking.js)
		const webcam = settings.kinect === 'camera' || (settings.kinect === '' && process.platform !== 'win32');
		const camera = MODE === 'hallway' && webcam;
		const allowed = (permission) => permission === 'fullscreen' || (camera && permission === 'media');
		session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => done(allowed(permission)));
		session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed(permission));
		// macOS asks once per app before any page may use the camera
		if (camera && process.platform === 'darwin') systemPreferences.askForMediaAccess('camera').catch(() => {});
		const blocker = powerSaveBlocker.start('prevent-display-sleep');
		app.on('before-quit', () => powerSaveBlocker.stop(blocker));

		origin = `http://127.0.0.1:${await startServer()}`;
		log('info', `${APP.name} ${app.getVersion()} started`, { settings: SETTINGS_FILE });
		startKinectBridge();
		active = createWindow({ show: true, fullscreen: settings.fullscreen });
		state.createdAt = Date.now();
		watch();
	});
}

// the GPU process is shared by every window: when it goes, the page has to start again
app.on('child-process-gone', (_e, details) => {
	log('error', `child process gone: ${details.type} (${details.reason})`);
	if (details.type === 'GPU' && !quitting) restart(`gpu-process-gone:${details.reason}`);
});
app.on('before-quit', () => {
	quitting = true;
});
app.on('window-all-closed', () => app.quit());
process.on('uncaughtException', (err) => log('error', `main process: ${err.stack ?? err.message}`));
process.on('unhandledRejection', (reason) => log('error', `main process: ${String(reason)}`));
