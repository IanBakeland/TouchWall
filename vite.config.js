import { phoneServer } from './server/phoneServer.js';

export default {
	// Relative asset paths, so the build also works from a sub folder or a file server.
	base: './',
	plugins: [phoneServer()],
	// host: true listens on every network card, not only localhost: phones on the same
	// Wi-Fi must reach the server. Only run this on a network you trust (see README).
	server: { host: true },
	preview: { host: true },
	build: {
		chunkSizeWarningLimit: 1200, // three.js WebGPU alone is ~900 kB minified
		rolldownOptions: {
			// two pages: the wall and the phone filter
			input: { wall: 'index.html', phone: 'phone.html' },
		},
	},
};
