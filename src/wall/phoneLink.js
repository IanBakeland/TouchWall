// Connection from the wall to the phone server: server/phoneServer.js locally, or the
// Cloudflare Worker (worker/index.js) when the wall is online. Both speak the same protocol.
//
// Server-Sent Events (EventSource) instead of WebSockets or polling: the data only flows
// one way (server -> wall), the browser reconnects by itself after a network hiccup or a
// server restart, and it needs no library.
//
// Without a server (a static build without VITE_PHONE_SERVER) /api/wall does not exist:
// the wall simply runs without phone zones.

import { apiUrl } from '../shared/phoneApi.js';

export function connectPhones({ room, onZones }) {
	if (typeof EventSource === 'undefined') return;
	const source = new EventSource(apiUrl('wall', { room }));
	source.addEventListener('zones', (e) => onZones(JSON.parse(e.data)));
	source.addEventListener('error', () => {
		// Phones cannot keep their zone alive while the server is gone, so let the zones
		// fade out instead of freezing them on the wall. The server sends the real state
		// again as soon as the connection is back.
		onZones([]);
	});
}
