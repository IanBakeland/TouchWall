// Runs the LiDAR bridge (bridge/server.js) inside the Vite server, so `npm run dev` or
// `npm start` is the only command on the wall computer, and the page reads the lidar from
// its own origin (no CORS, no extra port, no second process to keep alive).
//
// LIDAR environment variable:
//   (unset)               real lidar, serial port auto-detected
//   fake                  simulated wall with scripted visitors (no hardware)
//   /dev/cu.usbserial-…   real lidar on this serial port
//   http://host:port      a bridge already running elsewhere (node bridge/server.js): proxy only
//   off                   no bridge at all (e.g. ?input=mouse development)
//
// SENSOR environment variable, the ESP32 distance sensor (bridge/distance.js), local bridge only:
//   (unset)               auto-detected (a USB serial port that is not the lidar's chip)
//   /dev/cu.usbserial-…   on this serial port (needed for an ESP32 board with a CP210x chip)
//   off                   no distance sensor
// With LIDAR=fake the sensor is fake too.

import { createBridge } from '../bridge/server.js';

export function lidarBridge(mode = process.env.LIDAR ?? '') {
	const remote = /^https?:\/\//.test(mode);
	const proxy = { '/lidar': { target: mode, changeOrigin: true } };

	function attach(server) {
		if (remote || mode === 'off') return;
		const sensor = process.env.SENSOR ?? '';
		const bridge = createBridge(mode === 'fake' ? { fake: true } : { device: mode, sensor });
		server.middlewares.use(bridge.handle);
		// Vite closes the server on Ctrl+C and on a config restart: free the serial port, so
		// the next bridge can open it (it retries every 2 s until it can).
		server.httpServer?.on('close', bridge.stop);
	}

	return {
		name: 'lidar-bridge',
		config: () => (remote ? { server: { proxy }, preview: { proxy } } : {}),
		configureServer: attach,
		configurePreviewServer: attach,
	};
}
