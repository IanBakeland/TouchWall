import { lidarBridge } from './server/lidarBridge.js';
import { phoneServer } from './server/phoneServer.js';

export default {
	// Relative asset paths, so the build also works from a sub folder or a file server.
	base: './',
	plugins: [phoneServer(), lidarBridge(), pageLinks()],
	// host: true listens on every network card, not only localhost: phones on the same
	// Wi-Fi must reach the server. Only run this on a network you trust (see README).
	// The LiDAR bridge's routes (/lidar/*) are part of this server, so they are reachable
	// wherever it is; standalone (node bridge/server.js) the bridge listens on 127.0.0.1.
	server: { host: true },
	preview: { host: true },
	build: {
		chunkSizeWarningLimit: 1200, // three.js WebGPU alone is ~900 kB minified
		rolldownOptions: {
			// four pages: the wall, the phone filter, the LED portal (3D, phones only) and the hallway
			// screen (people walking past, Kinect v2)
			input: { wall: 'index.html', phone: 'phone.html', portal: 'portal.html', hallway: 'hallway.html' },
		},
	},
};

// After Vite's own address lines: a link per page, so npm start shows where the touch wall, the
// LED portal and the hallway are. Local addresses only: WebGPU needs localhost (or HTTPS), so the portal does not
// start from another computer's network address.
function pageLinks() {
	const add = (server) => {
		const printUrls = server.printUrls.bind(server);
		server.printUrls = () => {
			printUrls();
			const local = server.resolvedUrls?.local[0];
			if (!local) return;
			console.log(`\n  Touch wall:  ${local}`);
			console.log(`  LED portal:  ${local}portal.html`);
			console.log(`  Hallway:     ${local}hallway.html?kinect=camera`
				+ '  (Kinect: ?kinect=ws://127.0.0.1:8181, simulated people: ?kinect=sim)\n');
		};
	};
	return { name: 'aw-page-links', configureServer: add, configurePreviewServer: add };
}
