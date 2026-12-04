// Starts the Python LiDAR bridge (bridge/server.py) together with the Vite server and
// proxies /lidar/* to it, so `npm run dev` or `npm start` is the only command on the wall
// computer, and the page reads the lidar from its own origin (no CORS, no extra port).
//
// Why Python and not Node: Node cannot open a serial port without a native add-on
// (serialport), while Python's standard library has termios. The bridge stays a tiny
// stdlib script that is already proven on the RPLIDAR C1.
//
// LIDAR environment variable:
//   (unset)               real lidar, serial port auto-detected
//   fake                  simulated wall with scripted visitors (no hardware)
//   /dev/cu.usbserial-…   real lidar on this serial port
//   http://host:port      a bridge that is already running elsewhere: proxy only
//   off                   no bridge at all (e.g. ?input=mouse development)

import { spawn } from 'node:child_process';

const PORT = 8010;
const RESTART_DELAY = 2000; // ms; the bridge also retries the lidar itself every 2 s

export function lidarBridge(mode = process.env.LIDAR ?? '') {
	const remote = /^https?:\/\//.test(mode);
	const target = remote ? mode : `http://127.0.0.1:${PORT}`;
	const proxy = { '/lidar': { target, changeOrigin: true } };
	let child = null;
	let stopped = false;

	function start() {
		if (stopped || remote || mode === 'off') return;
		const args = ['bridge/server.py', '--port', String(PORT)];
		if (mode === 'fake') args.push('--fake');
		else if (mode) args.push('--device', mode);
		child = spawn('python3', args, { stdio: 'inherit' });
		child.on('error', (err) => console.error(`[lidar] could not start python3: ${err.message}`));
		// The bridge only exits on a real problem (port taken, crash): start it again, so the
		// wall recovers without an operator.
		child.on('exit', (code) => {
			child = null;
			if (stopped) return;
			console.error(`[lidar] bridge exited (${code}), restarting in ${RESTART_DELAY / 1000} s`);
			setTimeout(start, RESTART_DELAY).unref();
		});
	}

	function stop() {
		stopped = true;
		child?.kill();
	}

	function attach(server) {
		start();
		server.httpServer?.on('close', stop);
		process.once('exit', stop);
	}

	return {
		name: 'lidar-bridge',
		config: () => ({ server: { proxy }, preview: { proxy } }),
		configureServer: attach,
		configurePreviewServer: attach,
	};
}
