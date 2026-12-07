// Phone filters, local version: the phone API inside the Vite server (dev and preview).
// Port of /project1/filter_zones/webserver_filters_callbacks (a Web Server DAT on port 9980).
// The online version is worker/index.js; both run the same hub.js.
//
// Why inside Vite: a web page cannot run a server, but phones need one address to send
// their choice to, and the wall needs to hear about it. Vite already runs a Node server
// for the page, so a plugin adds a few routes to it: one command (npm run dev / preview)
// starts everything, on one port, without internet.
//
//   GET /phone          -> redirect to the phone page (phone.html)
//   GET /api/info       -> { phoneUrls } the addresses phones on this network can use
//   GET /api/wall       -> Server-Sent Events; first event "info" = { phoneUrls }
//   GET /api/select | product | ping   -> see hub.js
//
// The categories and products themselves are plain files (public/photos/*.csv) that the
// phone page reads directly, so they need no API.

import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';

import { parseLibrary } from '../src/shared/library.js';
import { createHub, SSE_HEADERS } from './hub.js';

export function phoneServer() {
	return {
		name: 'aw-phone-server',
		configureServer(server) {
			attach(server);
		},
		configurePreviewServer(server) {
			attach(server);
		},
	};
}

function attach(server) {
	const hub = createHub(readLibrary(server.config.publicDir));
	const heartbeat = setInterval(() => hub.tick(), 1000);
	heartbeat.unref(); // never keep Node alive just for this timer
	server.httpServer?.on('close', () => clearInterval(heartbeat));

	server.middlewares.use((req, res, next) => {
		const url = new URL(req.url, 'http://localhost');
		if (url.pathname === '/phone' || url.pathname === '/phone/') {
			res.statusCode = 302;
			res.setHeader('Location', '/phone.html');
			return res.end();
		}
		if (!url.pathname.startsWith('/api/')) return next();
		if (req.method !== 'GET') return reply(res, 405, { error: 'GET only' });

		const route = url.pathname.slice(5);
		if (route === 'info') return reply(res, 200, { phoneUrls: phoneUrls(server) });
		if (route === 'wall') {
			res.writeHead(200, SSE_HEADERS);
			res.write(`event: info\ndata: ${JSON.stringify({ phoneUrls: phoneUrls(server) })}\n\n`);
			const remove = hub.addWall((text) => res.write(text));
			req.on('close', remove);
			return;
		}
		return reply(res, ...hub.request(route, url.searchParams));
	});
}

function reply(res, status, body) {
	res.statusCode = status;
	res.setHeader('Content-Type', 'application/json');
	res.setHeader('Cache-Control', 'no-store');
	// as the Worker: the visitor site (AAW_QR_Site) runs on another origin; GET only, no cookies
	res.setHeader('Access-Control-Allow-Origin', '*');
	res.end(JSON.stringify(body));
}

function readLibrary(publicDir) {
	const read = (name) => readFileSync(join(publicDir, 'photos', name), 'utf8');
	return parseLibrary(read('photos.csv'), read('groups.csv'));
}

// The addresses a phone on the same network can open: one per network card (Wi-Fi,
// Ethernet). Internal (127.0.0.1) and IPv6 addresses are useless to type on a phone.
function phoneUrls(server) {
	const address = server.httpServer?.address();
	const port = typeof address === 'object' && address ? address.port : server.config.server.port;
	return Object.values(networkInterfaces())
		.flat()
		.filter((a) => a && a.family === 'IPv4' && !a.internal)
		.map((a) => `http://${a.address}:${port}/phone`);
}
