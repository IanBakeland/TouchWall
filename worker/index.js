// Phone filters, online version: a Cloudflare Worker for when the wall runs on GitHub Pages.
// GitHub Pages only serves files, so the phones need a small server somewhere else. This one
// runs the same hub.js as the local Vite server (server/phoneServer.js).
//
// Why a server and not WebRTC (phone <-> wall directly): WebRTC still needs a server to set
// up each connection, often fails on mobile data and strict venue Wi-Fi without an extra
// (paid) relay, and every phone drops when the wall reloads. See README "Technical decisions".
//
// One Durable Object per room. A Durable Object is a single instance with its own memory,
// so all phones of one wall see the same zone list, in order.
//
// The room code is the key: the wall shows it inside its QR code, so only people who see
// the wall can steer it. Requests without a valid room never reach a Durable Object.
//
//   GET /api/wall?room=                      -> Server-Sent Events, see hub.js
//   GET /api/select|product|tilt|ping?room=&sid=  -> see hub.js
// Deploy: npx wrangler deploy (config in wrangler.toml)

import { DurableObject } from 'cloudflare:workers';

import photosCsv from '../public/photos/photos.csv';
import groupsCsv from '../public/photos/groups.csv';
import { parseLibrary } from '../src/shared/library.js';
import { createHub, SSE_HEADERS } from '../server/hub.js';

const ROOM_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

// The phone page and the wall are on github.io, this Worker on workers.dev: the browser only
// lets them read the answers with this header. No cookies are used, so "*" is safe.
const CORS = { 'Access-Control-Allow-Origin': '*' };

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		if (request.method !== 'GET') return json(405, { error: 'GET only' });
		if (!url.pathname.startsWith('/api/')) return json(404, { error: 'not found' });
		const room = url.searchParams.get('room') ?? '';
		if (!ROOM_PATTERN.test(room)) return json(400, { error: 'invalid room' });
		return env.ZONES.get(env.ZONES.idFromName(room)).fetch(request);
	},
};

export class Zones extends DurableObject {
	constructor(ctx, env) {
		super(ctx, env);
		// Kept in memory only. While a wall is connected the object stays alive; if
		// Cloudflare restarts it anyway, phones see "nothing selected" and choose again.
		this.hub = createHub(parseLibrary(photosCsv, groupsCsv));
		this.heartbeat = 0;
	}

	async fetch(request) {
		const url = new URL(request.url);
		const route = url.pathname.slice(5);
		if (route !== 'wall') return json(...this.hub.request(route, url.searchParams));

		const { readable, writable } = new TransformStream();
		const writer = writable.getWriter();
		const encoder = new TextEncoder();
		// A wall that went away is noticed when a write fails (at the latest on the
		// keep-alive line): then it is removed.
		const remove = this.hub.addWall((text) => writer.write(encoder.encode(text)).catch(stop));
		const self = this;
		function stop() {
			remove();
			if (self.hub.wallCount === 0) {
				clearInterval(self.heartbeat);
				self.heartbeat = 0;
			}
		}
		// Expire quiet phones once a second, only while a wall is watching.
		if (!this.heartbeat) this.heartbeat = setInterval(() => this.hub.tick(), 1000);
		return new Response(readable, { headers: { ...SSE_HEADERS, ...CORS } });
	}
}

function json(status, body) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS },
	});
}
