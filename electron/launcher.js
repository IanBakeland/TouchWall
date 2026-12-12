// ─── Architect@Work Experience: one desktop app for the three experiences ────────────────────
// A layer around the existing apps, not a rewrite of them. This process shows the choice (launcher/)
// and starts each experience as its own child process running the unchanged electron/main.js
// (`--app=wall|portal|hallway`), exactly as the separate apps run it: its own window, watchdog,
// settings and logs in its own user folder, the LiDAR bridge (wall) or the Kinect bridge (hallway,
// Windows) inside it. A child that crashes cannot take the launcher or another experience with it,
// and ending the child process gives its serial port, camera or Kinect back to the system.
//
//   no --app=   the launcher: one experience at a time (they would compete for the screen and,
//               for the wall and hallway, a sensor), started, watched, restarted after a crash, stopped
//   --app=X     an experience, started by the launcher: main.js, plus a way for the launcher to end it
//
// Packaged (electron/builder-launcher.cjs) this file is the app's main; in development:
// `npm run app` (electron electron/launcher.js). Launcher settings: settings.json in its user folder.

import { app, BrowserWindow, globalShortcut, ipcMain, session, shell } from 'electron';
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;

if (arg('app') !== null) await runExperience();
else runLauncher();

// ─── An experience, as the launcher's child ─────────────────────────────────────────────────────
// main.js unchanged. The launcher ends it with "quit" on stdin, the same app.quit() as closing its
// window (its before-quit handlers stop the LiDAR bridge, the Kinect bridge and the screen-awake
// lock). Windows has no signals to quit gracefully with, so stdin works the same everywhere. When the
// launcher itself is gone (stdin closes), the experience ends too: nothing keeps holding a sensor
// that a restarted launcher would need.
async function runExperience() {
	if (process.env.TOUCHWALL_LAUNCHER === '1') {
		process.stdin.setEncoding('utf8');
		process.stdin.on('data', (text) => text.includes('quit') && app.quit());
		process.stdin.on('end', () => app.quit());
		process.stdin.on('error', () => app.quit());
	}
	await import('./main.js');
}

// ─── The launcher ───────────────────────────────────────────────────────────────────────────────
function runLauncher() {
	// what the cards say; the visuals are launcher/<id>.jpg. Only these ids are ever started.
	const EXPERIENCES = {
		wall: {
			name: 'TouchWall',
			app: 'TouchWall',
			text: 'The material wall. Visitors touch the 7 × 3 m wall; a LiDAR finds their hands.',
			input: 'LiDAR + distance sensor',
		},
		portal: {
			name: 'Portal',
			app: 'TouchWall LED Portal',
			text: 'The LED portal. The material web on the tunnel walls, steered by phones.',
			input: 'Phones',
		},
		hallway: {
			name: 'Hallway',
			app: 'TouchWall Hallway',
			text: 'The hallway screen. People walking past move the web; who stands still reveals a material.',
			input: process.platform === 'win32' ? 'Kinect v2' : 'Webcam',
		},
	};
	const RESTARTS = { max: 3, windowMs: 60000 }; // crashes within a minute before it stops trying
	const STOP_MS = 6000; // a quit that takes longer than this: the process is ended by force
	const SHORTCUT = 'CommandOrControl+Shift+L'; // back to the launcher from a running experience

	app.setName('Architect@Work Experience');
	app.setPath('userData', join(app.getPath('appData'), 'Architect@Work Experience'));
	const LAUNCHER = fileURLToPath(import.meta.url);
	const UI = fileURLToPath(new URL('launcher/', import.meta.url));

	// ─── Log ───
	const LOG_DIR = join(app.getPath('userData'), 'logs');
	mkdirSync(LOG_DIR, { recursive: true });
	function log(level, msg) {
		const line = `[${new Date().toISOString()}] [${level.toUpperCase()}] ${msg}`;
		console.log(line);
		try {
			appendFileSync(join(LOG_DIR, 'launcher.log'), `${line}\n`);
		} catch {
			// disk full or locked: keep running
		}
	}

	// ─── Settings: start = an experience to start by itself (a kiosk PC after a power cut) ───
	const SETTINGS_FILE = join(app.getPath('userData'), 'settings.json');
	let settings = { start: '' };
	try {
		settings = { ...settings, ...JSON.parse(readFileSync(SETTINGS_FILE, 'utf8')) };
	} catch {
		writeFileSync(SETTINGS_FILE, `${JSON.stringify(settings, null, '\t')}\n`);
	}
	const autostart = arg('start') ?? settings.start;

	// ─── State, sent to the window on every change ───
	// phase: idle · starting (process started, page not drawn yet) · running · stopping
	const state = { phase: 'idle', id: null, error: null, failed: null };
	let child = null, win = null, quitting = false, crashes = [], stopTimer = null, tail = [];

	const view = () => ({
		...state,
		platform: process.platform,
		shortcut: process.platform === 'darwin' ? '⌘ ⇧ L' : 'Ctrl + Shift + L',
		experiences: Object.entries(EXPERIENCES).map(([id, e]) => ({ id, ...e })),
	});
	function set(changes) {
		Object.assign(state, changes);
		if (win && !win.isDestroyed()) win.webContents.send('launcher:state', view());
	}

	// ─── Start, watch, stop ───
	function start(id, { restart = false } = {}) {
		if (!Object.hasOwn(EXPERIENCES, id)) return { ok: false, error: 'unknown experience' };
		if (child) return { ok: false, error: `${EXPERIENCES[state.id].name} is still running` };
		if (!restart) crashes = [];
		// the experience's own settings (lidar=fake, kinect=sim…) can be given to the launcher too
		const pass = process.argv.filter((a) => /^--(room|lidar|sensor|input|kinect|points|webgl|fullscreen)=/.test(a));
		const args = app.isPackaged ? [`--app=${id}`, ...pass] : [LAUNCHER, `--app=${id}`, ...pass];
		log('info', `starting ${id}${restart ? ` (restart ${crashes.length})` : ''}`);
		tail = [];
		let served = false;
		const proc = spawn(process.execPath, args, {
			env: { ...process.env, TOUCHWALL_LAUNCHER: '1' },
			stdio: ['pipe', 'pipe', 'pipe'],
			windowsHide: false,
		});
		child = proc;
		set({ phase: 'starting', id, error: null });
		const read = (data) => {
			for (const line of String(data).split(/\r?\n/).filter(Boolean)) {
				tail = [...tail.slice(-30), line];
				if (line.includes('] serving ')) served = true;
				// main.js logs this once the page has drawn (watchdog ready): the launcher can step aside
				if (line.includes('] page ready') && proc === child && state.phase === 'starting') {
					set({ phase: 'running' });
					win?.hide();
				}
			}
		};
		proc.stdout.on('data', read);
		proc.stderr.on('data', read);
		proc.stdin.on('error', () => {}); // the child already gone: nothing to tell it
		proc.on('error', (err) => {
			log('error', `${id} could not start: ${err.message}`);
			if (proc === child) {
				child = null;
				back(`${EXPERIENCES[id].name} could not start: ${err.message}`, id);
			}
		});
		proc.on('exit', (code, signal) => {
			if (proc !== child) return;
			child = null;
			clearTimeout(stopTimer);
			globalShortcut.unregister(SHORTCUT);
			const stopping = state.phase === 'stopping';
			log(stopping || code === 0 ? 'info' : 'error', `${id} exited (${signal ?? `code ${code}`})`);
			if (quitting) return;
			if (stopping || (code === 0 && served)) return back(null); // asked to stop, or closed (⌘Q, Alt+F4)
			if (code === 0) {
				// main.js quits at once when its single-instance lock is taken
				return back(`${EXPERIENCES[id].app} is already running on this computer (the separate app, or a second `
					+ 'launcher). Close it first: both would want the same screen and sensor.', id);
			}
			const now = Date.now();
			crashes = [...crashes.filter((t) => now - t < RESTARTS.windowMs), now];
			if (crashes.length <= RESTARTS.max) {
				log('warn', `${id} crashed, restarting (${crashes.length}/${RESTARTS.max})`);
				return setTimeout(() => !quitting && !child && start(id, { restart: true }), 1000);
			}
			back(`${EXPERIENCES[id].name} stopped unexpectedly ${crashes.length} times within a minute. Last output:\n${tail.slice(-8).join('\n')}`, id);
		});
		globalShortcut.register(SHORTCUT, stop);
		return { ok: true };
	}

	function stop() {
		if (!child || state.phase === 'stopping') return { ok: !!child };
		const proc = child;
		log('info', `stopping ${state.id}`);
		set({ phase: 'stopping' });
		proc.stdin.write('quit\n');
		// still there after STOP_MS (a frozen main process): end it and everything it started
		stopTimer = setTimeout(() => kill(proc), STOP_MS);
		return { ok: true };
	}

	// the process and its children (KinectBridge.exe on Windows), by force
	function kill(proc) {
		if (proc.exitCode !== null || proc.signalCode !== null) return;
		log('warn', `pid ${proc.pid} did not quit, ending it`);
		if (process.platform === 'win32') spawn('taskkill', ['/pid', String(proc.pid), '/t', '/f'], { windowsHide: true });
		else proc.kill('SIGKILL');
	}

	// failed: whose settings and logs the error's button opens
	function back(error, failed = null) {
		set({ phase: 'idle', id: null, error, failed });
		if (!win || win.isDestroyed()) return createWindow();
		win.show();
		win.focus();
	}

	// ─── The window ───
	function createWindow() {
		win = new BrowserWindow({
			width: 1280,
			height: 800,
			minWidth: 960,
			minHeight: 640,
			backgroundColor: '#000000',
			autoHideMenuBar: true,
			title: 'Architect@Work Experience',
			icon: join(UI, 'icon.png'), // Windows and Linux; macOS takes the app bundle's icon
			webPreferences: {
				preload: join(UI, 'preload.cjs'),
				contextIsolation: true,
				sandbox: true,
				nodeIntegration: false,
			},
		});
		win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
		win.webContents.on('will-navigate', (e) => e.preventDefault());
		win.webContents.on('before-input-event', (e, input) => {
			if (input.type === 'keyDown' && input.key === 'F11') {
				win.setFullScreen(!win.isFullScreen());
				e.preventDefault();
			}
		});
		// closing the launcher closes everything, the running experience too
		win.on('closed', () => {
			win = null;
			app.quit();
		});
		win.loadFile(join(UI, 'index.html'));
		return win;
	}

	// ─── IPC: four requests, only from the launcher's own page, every argument checked ───
	const fromLauncher = (e) => win && e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame;
	ipcMain.handle('launcher:state', (e) => (fromLauncher(e) ? view() : null));
	ipcMain.handle('launcher:start', (e, id) => (fromLauncher(e) && typeof id === 'string' ? start(id) : { ok: false }));
	ipcMain.handle('launcher:stop', (e) => (fromLauncher(e) ? stop() : { ok: false }));
	// the experience's own user folder: settings.json and logs/watchdog.log, for an operator
	ipcMain.handle('launcher:folder', async (e, id) => {
		if (!fromLauncher(e) || typeof id !== 'string' || !Object.hasOwn(EXPERIENCES, id)) return { ok: false };
		return { ok: !(await shell.openPath(join(app.getPath('appData'), EXPERIENCES[id].app))) };
	});

	if (!app.requestSingleInstanceLock()) {
		app.quit(); // the launcher is already open: that one comes to the front (below)
		return;
	}
	app.on('second-instance', () => {
		if (state.phase === 'idle' && win) {
			win.show();
			win.focus();
		}
	});
	app.whenReady().then(() => {
		// the launcher page asks for nothing: no camera, microphone, notifications…
		session.defaultSession.setPermissionRequestHandler((_wc, _permission, done) => done(false));
		if (!app.isPackaged) app.dock?.setIcon(join(UI, 'icon.png')); // packaged: the bundle's icon.icns
		log('info', `Architect@Work Experience ${app.getVersion()} started`);
		createWindow();
		if (autostart) {
			const result = start(autostart);
			if (!result.ok) set({ error: `settings.json: start "${autostart}": ${result.error}` });
		}
	});
	// quit only once the experience has ended (by force after STOP_MS): never leave one holding a sensor
	app.on('before-quit', (e) => {
		quitting = true;
		if (!child) return;
		e.preventDefault();
		child.once('exit', () => app.quit());
		stop();
	});
	app.on('will-quit', () => globalShortcut.unregisterAll());
	app.on('window-all-closed', () => app.quit());
	process.on('uncaughtException', (err) => log('error', `launcher: ${err.stack ?? err.message}`));
	process.on('unhandledRejection', (reason) => log('error', `launcher: ${String(reason)}`));
}
