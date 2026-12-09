// Filter zones on the wall: one zone per phone that picked a subcategory or product.
// Port of the per-frame part of /project1/filter_zones/zones (Update) + script_zones.
//
// Who does what:
//   server/zoneSessions.js  which phone owns which zone slot (sessions, timeouts)
//   this file               how each slot looks right now: it fades in and out, starts a
//                           new "filter event" (its age drives the energy wave and the
//                           formation in the shader) and drifts slowly around its spot.
// The fading has to run every frame, so it lives on the wall and not on the server.
//
// The shader gets everything through one small float texture (zoneData):
//   row 0: zone z = (x, y, radius, strength)           TouchDesigner uZone
//   row 1: zone z = (subcategory, age (s), product, energy scale)  TouchDesigner uZoneInfo,
//          + how strong the filter event's energy wave is (cfg.productEnergy for a product)
//   row 2: group g = (first photo id, photo count)     TouchDesigner uGroups
// A texture instead of uniforms because WGSL functions called through wgslFn() take
// plain parameters, and 6 + 6 + 25 vectors would need many separate uniforms.

import * as THREE from 'three/webgpu';
import { MAX_ZONES, ZONE_SLOTS } from '../shared/config.js';

export const MAX_GROUPS = 25; // must match MAX_GROUPS in shaders/particles.wgsl
const WIDTH = Math.max(MAX_GROUPS, MAX_ZONES);
const NO_EVENT = -999;
const TILT_EASE = 0.12; // s, time constant of the tilt smoothing

// groups = [{ start, count }] from groups.csv, cfg = zones config (config.js),
// places = where each zone sits on the wall (m): ZONE_SLOTS, or the LED portal's (config.portal)
export function createZones(groups, cfg, places = ZONE_SLOTS) {
	const data = new Float32Array(WIDTH * 3 * 4);
	groups.slice(0, MAX_GROUPS).forEach((g, i) => {
		data[(2 * WIDTH + i) * 4] = g.start;
		data[(2 * WIDTH + i) * 4 + 1] = g.count;
	});
	const texture = new THREE.DataTexture(data, WIDTH, 3, THREE.RGBAFormat, THREE.FloatType);
	texture.minFilter = THREE.NearestFilter; // read with textureLoad(): exact values, no filtering
	texture.magFilter = THREE.NearestFilter;
	texture.needsUpdate = true;

	// What the server says each slot should show: { sid, group, product } or null.
	let assigned = new Array(MAX_ZONES).fill(null);

	// Live state per slot (same fields as `slots` in filter_zones/zones).
	const slots = Array.from({ length: MAX_ZONES }, (_, i) => ({
		slot: i,
		owner: null,     // session id shown now (null = free)
		group: 0,
		product: -1,
		s: 0,            // strength 0..1
		start: NO_EVENT, // wall time (s) when the current filter event started
		armed: true,     // a fully faded slot starts a new event when it is used again
		pick: null,      // the phone's current product pick ("sid/product") and when it came
		pickedAt: 0,
		x: 0,
		y: 0,
		tx: 0,           // the phone's tilt, smoothed: -1..1 left/right and towards/away
		ty: 0,
		age: 999,
	}));

	// Test phone (GUI): shows a subcategory without a real phone, like the "Test Phone"
	// page of filter_zones. It takes its slot over directly.
	function withTestPhone(list) {
		if (cfg.testGroup < 0 || cfg.testGroup >= groups.length) return list;
		const out = list.slice();
		out[cfg.testSlot] = { sid: 'test', group: cfg.testGroup, product: -1 };
		return out;
	}

	return {
		texture,
		slots,

		// Called whenever the server sends a new slot list.
		setAssignments(list) {
			assigned = Array.from({ length: MAX_ZONES }, (_, i) => list[i] ?? null);
		},

		// Advance all zones one frame. dt = frame time (s), now = wall time (s).
		update(dt, now) {
			const current = withTestPhone(assigned);
			// exponential easing: a zone needs about Zone Fade seconds to fade in or out
			const k = 1 - Math.exp(-dt / Math.max(cfg.fade / 3, 1e-3));
			// the phone sends its tilt a few times a second: ease over ~0.3 s so it moves smoothly
			const kt = 1 - Math.exp(-dt / TILT_EASE);

			slots.forEach((sl, i) => {
				let want = current[i];
				// A picked product stays Product Hold seconds, then the zone lets go of it like a
				// hand leaving the wall; a new pick on that phone shows again. The phone keeps
				// its zone slot on the server, so its next pick lands in the same zone.
				const pick = want?.product >= 0 ? `${want.sid}/${want.product}` : null;
				if (pick !== sl.pick) {
					sl.pick = pick;
					sl.pickedAt = now;
				}
				if (pick && cfg.productHold > 0 && now - sl.pickedAt > cfg.productHold) want = null;
				let target = 0;
				if (want) {
					// A group change first fades the zone out; only a (nearly) empty zone
					// switches to the new group and starts a fresh event.
					if (want.group === sl.group || sl.s < 0.03) {
						if (sl.group !== want.group || sl.start < 0 || (sl.s < 0.03 && sl.armed)) {
							sl.start = now; // trigger -> acceleration -> redistribution -> formation
							sl.armed = false;
						}
						sl.group = want.group;
						sl.owner = want.sid;
						// a new product in the same zone starts a fresh event in place
						if (want.product !== sl.product) {
							sl.product = want.product;
							if (want.product >= 0) sl.start = now;
						}
						target = 1;
					}
				}
				sl.s += (target - sl.s) * k;
				const [tx, ty] = want?.tilt ?? [0, 0];
				sl.tx += (tx / 100 - sl.tx) * kt;
				sl.ty += (ty / 100 - sl.ty) * kt;
				if (sl.s < 1e-3 && target === 0) {
					sl.s = 0;
					sl.armed = true;
					sl.start = NO_EVENT;
					sl.owner = null;
				}
				// zones drift slowly around their slot centre
				const [bx, by] = places[i];
				sl.x = bx + cfg.drift * Math.sin(now * 0.05 + i * 1.7);
				sl.y = by + cfg.drift * 0.48 * Math.sin(now * 0.04 + i * 2.3);
				sl.age = sl.start >= 0 ? Math.min(now - sl.start, 999) : 999;

				const z = i * 4;
				const info = (WIDTH + i) * 4;
				data[z] = sl.x;
				data[z + 1] = sl.y;
				data[z + 2] = cfg.radius;
				data[z + 3] = sl.s;
				data[info] = sl.group;
				data[info + 1] = sl.age;
				data[info + 2] = want ? sl.product : -1;
				// a product forms calmly, like a touch (its material comes from the reveal);
				// a subcategory keeps TD's energy wave
				data[info + 3] = sl.product >= 0 ? cfg.productEnergy : 1;
			});
			texture.needsUpdate = true;
			return slots;
		},
	};
}
