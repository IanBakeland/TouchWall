// The phone API without any network code: input checks, zone sessions and the event
// stream text for the walls. Two hosts run it, so both behave exactly the same:
//   server/phoneServer.js   local, inside Vite (npm run dev / preview), Node
//   worker/index.js         online, a Cloudflare Durable Object (one per room)
//
// Routes (GET, answer { slot, group, product, walls }; slot null = waiting for a free zone,
// walls = how many walls are listening to this room right now, so a phone can tell
// "sent" from "the wall has it"):
//   select?sid=&g=    pick subcategory g (0..24), or -1 to clear
//   product?sid=&p=   form product (photo id) p in this phone's zone
//   tilt?sid=&x=&y=   how the phone is tilted while its product is open (-100..100 each)
//   ping?sid=         keep this phone's zone alive
//   wall              Server-Sent Events for the wall: event "zones" = slot list

import { MAX_ZONES, zones as zoneConfig } from '../src/shared/config.js';
import { createZoneSessions } from './zoneSessions.js';

const SID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const KEEPALIVE_TICKS = 20; // a comment line every 20 ticks (s) keeps proxies from closing the stream

export const SSE_HEADERS = {
	'Content-Type': 'text/event-stream',
	'Cache-Control': 'no-store',
};

export function createHub(library) {
	const sessions = createZoneSessions({
		maxZones: MAX_ZONES,
		timeout: zoneConfig.timeout,
		fade: zoneConfig.fade,
		groupCount: library.groups.length,
		photoGroups: library.photos.map((p) => p.groupId),
		now: () => Date.now() / 1000,
	});
	const walls = new Set(); // write(text) functions, one per connected wall
	let lastZones = '';
	let ticks = 0;

	// Send the slot list to every wall, but only when it changed.
	function broadcast() {
		const json = JSON.stringify(sessions.snapshot());
		if (json === lastZones) return;
		lastZones = json;
		for (const write of walls) write(`event: zones\ndata: ${json}\n\n`);
	}

	return {
		// A phone request. Everything a phone sends is untrusted: check it first.
		// Returns [httpStatus, body].
		request(route, params) {
			const sid = params.get('sid') ?? '';
			if (!SID_PATTERN.test(sid)) return [400, { error: 'invalid sid' }];
			const int = (name) => {
				const v = params.get(name);
				return v !== null && /^-?\d+$/.test(v) ? Number(v) : NaN;
			};
			let result;
			if (route === 'select') result = sessions.select(sid, int('g'));
			else if (route === 'product') result = sessions.product(sid, int('p'));
			else if (route === 'tilt') result = sessions.tilt(sid, int('x'), int('y'));
			else if (route === 'ping') result = sessions.ping(sid);
			else return [404, { error: 'unknown route' }];
			broadcast(); // written to every connected wall before the phone gets its answer
			return [200, { ...result, walls: walls.size }];
		},

		// A wall connects: it gets the current zones at once, then every change.
		// Returns a function that removes the wall again.
		addWall(write) {
			walls.add(write);
			write(`event: zones\ndata: ${JSON.stringify(sessions.snapshot())}\n\n`);
			return () => walls.delete(write);
		},

		get wallCount() {
			return walls.size;
		},

		// Call once a second while walls are connected: expires quiet phones (nobody else
		// would notice) and keeps idle streams open.
		tick() {
			broadcast();
			if (++ticks % KEEPALIVE_TICKS === 0) for (const write of walls) write(': keepalive\n\n');
		},
	};
}
