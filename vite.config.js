import { lidarBridge } from './server/lidarBridge.js';
import { phoneServer } from './server/phoneServer.js';

export default {
	// Relative asset paths, so the build also works from a sub folder or a file server.
	base: './',
	plugins: [phoneServer(), lidarBridge()],
	// host: true listens on every network card, not only localhost: phones on the same
	// Wi-Fi must reach the server. Only run this on a network you trust (see README).
	// The LiDAR bridge itself only listens on 127.0.0.1.
	server: { host: true },
	preview: { host: true },
	build: {
		chunkSizeWarningLimit: 1200, // three.js WebGPU alone is ~900 kB minified
		rolldownOptions: {
			// three pages: the wall, the phone filter and the LED portal (3D, phones only)
			input: { wall: 'index.html', phone: 'phone.html', portal: 'portal.html' },
		},
	},
};
