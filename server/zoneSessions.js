// Which phone owns which zone on the wall. Port of the session part of
// /project1/filter_zones/zones (Select, Product, Clear, Ping and the slot assignment in
// Update). Pure logic, no network: phoneServer.js calls it, test/zoneSessions.test.js
// checks it.
//
// Rules (same as TouchDesigner):
// - Every phone (session id `sid`) that picks a subcategory gets one of MAX_ZONES slots.
// - A phone that stays quiet longer than `timeout` seconds loses its slot.
// - A freed slot is only given away again after `fade` seconds, the time the wall needs
//   to fade the old zone out (TouchDesigner waits until its strength is below 0.05).
// - When all slots are busy, a phone waits (slot = null) and gets the next free one.
// - Not in TouchDesigner: a phone that opens a product while all slots are busy takes the
//   slot of the phone that has been on the wall the longest, which is let go (it sees its
//   place expire). The newest visitor gets priority; nobody keeps a slot forever.

// photoGroups[p] = group id of photo p; groupCount = number of subcategories.
// now() returns seconds; tests pass a fake clock.
export function createZoneSessions({ maxZones, timeout, fade, groupCount, photoGroups, now }) {
	const sessions = new Map(); // sid -> { group, product, tilt, last, slot, since (got its slot) }
	const slots = Array.from({ length: maxZones }, () => ({ sid: null, freeAt: 0 }));

	function touch(sid) {
		let s = sessions.get(sid);
		if (!s) {
			s = { group: null, product: -1, tilt: [0, 0], last: now(), slot: null };
			sessions.set(sid, s);
		}
		s.last = now();
		return s;
	}

	// Expire quiet phones, free their slots, hand free slots to waiting phones.
	function tick() {
		const t = now();
		for (const [sid, s] of sessions) {
			if (t - s.last > timeout) sessions.delete(sid);
		}
		for (const sl of slots) {
			if (sl.sid !== null && !sessions.has(sl.sid)) {
				sl.sid = null;
				sl.freeAt = t + fade;
			}
		}
		// Map keeps insertion order, so the phone that waited longest goes first.
		for (const [sid, s] of sessions) {
			if (s.slot !== null && slots[s.slot].sid === sid) continue;
			s.slot = null;
			const free = slots.findIndex((sl) => sl.sid === null && t >= sl.freeAt);
			if (free < 0) break;
			slots[free].sid = sid;
			s.slot = free;
			s.since = t;
		}
	}

	// A product pick while every slot is taken: the longest-held slot goes to this phone.
	// A slot that is only fading out counts as free soon, so nobody is pushed off for it.
	function takeOldest(sid) {
		const s = sessions.get(sid);
		if (s.slot !== null || slots.some((sl) => sl.sid === null)) return;
		const oldest = slots.reduce((a, b) => (sessions.get(b.sid).since < sessions.get(a.sid).since ? b : a));
		sessions.delete(oldest.sid);
		oldest.sid = sid;
		s.slot = slots.indexOf(oldest);
		s.since = now();
	}

	function info(sid) {
		tick();
		const s = sessions.get(sid);
		if (!s) return { slot: null, group: null, product: -1 };
		return { slot: s.slot, group: s.group, product: s.product };
	}

	return {
		// A phone picks subcategory `group` (0 .. groupCount - 1), or -1 to clear.
		select(sid, group) {
			if (!Number.isInteger(group) || group < 0 || group >= groupCount) return this.clear(sid);
			const s = touch(sid);
			s.group = group;
			s.product = -1;
			return info(sid);
		},

		// A phone picks one product (photo id): it is formed sharply in its zone.
		// The subcategory follows from the photo. Invalid ids change nothing.
		product(sid, photo) {
			if (!Number.isInteger(photo) || photo < 0 || photo >= photoGroups.length) return info(sid);
			const s = touch(sid);
			s.group = photoGroups[photo];
			s.product = photo;
			s.tilt = [0, 0];
			tick();
			takeOldest(sid);
			return info(sid);
		},

		clear(sid) {
			sessions.delete(sid);
			tick();
			return { slot: null, group: null, product: -1 };
		},

		// How the phone is tilted while its product is open: x = left/right, y = towards/away,
		// whole numbers -100..100 (out of range is clamped). Only for a phone showing a product.
		tilt(sid, x, y) {
			const s = sessions.get(sid);
			if (s && s.product >= 0 && Number.isInteger(x) && Number.isInteger(y)) {
				touch(sid);
				s.tilt = [x, y].map((v) => Math.max(-100, Math.min(100, v)));
			}
			return info(sid);
		},

		// Keep this phone's zone alive (the phone page pings every zones.pingInterval s).
		ping(sid) {
			if (sessions.has(sid)) touch(sid);
			return info(sid);
		},

		tick,

		// What every slot should show now: { sid, group, product, tilt } or null. Sent to the wall.
		snapshot() {
			tick();
			return slots.map((sl) => {
				const s = sl.sid !== null ? sessions.get(sl.sid) : null;
				return s ? { sid: sl.sid, group: s.group, product: s.product, tilt: s.tilt } : null;
			});
		},
	};
}
