// Per-frame hand data for the shaders: which material each hand shows, the bridges between
// people and the floating innovation words. The CHOP part of Particle_Web_v28 between
// touch_input and the particle shaders:
//   script_reveal   -> materials.js     script_touch_vel -> touch.js (vx, vy)
//   phone_link (ForcedPid) -> a phone's product is a hand with that exact photo
//   script_connect  -> links.js         script_concepts  -> words.js
//
// Everything reaches the GPU through one small float texture (like zoneData in zones.js),
// read with textureLoad(), one column per hand / link / word:
// Hand columns 0..REVEAL_HANDS-1 hold touches and phone products (assignColumns()); the
// rest of rows 0..1 stays empty (photo id -1). Row 2 is per touch slot (it pairs with the
// touch uniforms).
//   row 0  hand k = (x, y, strength, photo id or -1)        uReveal
//   row 1  hand k = (age (s), rel (s), 0, 0)                  uRevealAge
//   row 2  hand k = (vx, vy, 0, 0) (m/s)                      uTouchV
//   row 3  link k = (x1, y1, x2, y2)                          uLinkA
//   row 4  link k = (strength, 0, 0, 0)                       uLinkB
//   row 5  word k = (x, y, strength, concept id)              uWordA
//   row 6  word k = (hand 1, hand 2, age (s), fade (s))       uWordB
//   row 7  word k = (measured text width 0..1, 0, 0, 0)       (measured on the CPU, see photos.js)

import * as THREE from 'three/webgpu';
import { MAX_TOUCHES } from '../shared/config.js';
import { assignColumns, createMaterials, nearestPid } from './materials.js';
import { createLinks } from './links.js';
import { createWords } from './words.js';

const WIDTH = MAX_TOUCHES;
const ROWS = 8;
const REVEAL_HANDS = 4; // must match MAX_HANDS in shaders/reveal.wgsl
const NO_HAND = { x: 0, y: 0, s: 0, pid: -1, age: 0, rel: 0 };

// library = { photos, groups, concepts }, wordWidths[concept id] = text width 0..1
export function createNetwork({ library, wordWidths }) {
	const data = new Float32Array(WIDTH * ROWS * 4);
	const texture = new THREE.DataTexture(data, WIDTH, ROWS, THREE.RGBAFormat, THREE.FloatType);
	texture.minFilter = THREE.NearestFilter;
	texture.magFilter = THREE.NearestFilter;
	texture.needsUpdate = true;

	const materials = createMaterials(REVEAL_HANDS);
	const columns = new Array(REVEAL_HANDS).fill(null);
	let hands = [];
	// One touch is enough: every touch is a "tap" that stays tapHold seconds after the hand
	// left, at the spot where it was. A tap per touch, not per slot: a slot freed by a lifted
	// hand can carry a new touch elsewhere while the old material still stands.
	const taps = new Map(); // tap id -> { x, y, until }
	const slotTap = new Array(MAX_TOUCHES).fill(-1);
	const prevS = new Array(MAX_TOUCHES).fill(0);
	let nextTap = 0;
	const links = createLinks();
	const words = createWords({ concepts: library.concepts, photos: library.photos });
	const set = (row, col, values) => data.set(values, (row * WIDTH + col) * 4);

	return {
		texture,

		// slots = touch slots (touch.js), phones = zone slots (zones.js), now = wall clock (s),
		// time = flow time, wall = visible wall {x, y} (m),
		// cfg = { field, reveal, connect, concepts } (config.js)
		update({ dt, now, time, slots, phones, wall, cfg }) {
			// a phone's product is formed exactly; a new hand forms the innovation of a word it
			// touches, else the nearest material
			const choose = (x, y, inUse, slot) => {
				if (slot.pid >= 0) return slot.pid;
				const cid = cfg.concepts.on ? words.hitConcept(x, y, cfg.concepts.textHeight) : -1;
				if (cid >= 0) return words.bestMaterial(cid, inUse);
				return nearestPid(x, y, inUse, { field: cfg.field, wall, time, library });
			};
			// every tap and every phone product is a hand; the call to touch (invite.js) is
			// not: it gets no material
			slots.forEach((sl, i) => {
				if (sl.s > 0 && prevS[i] <= 0) slotTap[i] = -1;   // a new touch: a new tap
				const holding = sl.s > 0 && sl.s >= prevS[i];      // fading out = the hand left
				if (holding && !sl.invite) {
					if (!taps.has(slotTap[i])) slotTap[i] = nextTap++;
					taps.set(slotTap[i], { x: sl.x, y: sl.y, until: now + cfg.reveal.tapHold });
				}
				prevS[i] = sl.s;
			});
			for (const [id, tap] of taps) if (now > tap.until) taps.delete(id);
			const sources = [
				...[...taps].map(([id, t]) => ({ key: `t${id}`, x: t.x, y: t.y, s: 1, pid: -1 })),
				...phones.flatMap((z) => (z.s > 0 && z.product >= 0
					? [{ key: `p${z.slot}:${z.product}`, x: z.x, y: z.y, s: z.s, pid: z.product }] : [])),
			];
			const input = assignColumns(columns, sources, hands);
			hands = materials(input, now, cfg.reveal.release, choose);
			const bridges = links(dt, hands, cfg.connect);
			const floating = words.update(dt, now, hands, wall, cfg);

			for (let k = 0; k < WIDTH; k++) {
				const h = hands[k] ?? NO_HAND;
				set(0, k, [h.x, h.y, h.s, h.pid]);
				set(1, k, [h.age, h.rel, 0, 0]);
				set(2, k, [slots[k].vx, slots[k].vy, 0, 0]); // per touch slot: the wake in sim.wgsl
			}
			bridges.forEach((L, k) => {
				set(3, k, L.pos);
				set(4, k, [L.str, 0, 0, 0]);
			});
			floating.forEach((w, k) => {
				set(5, k, [w.x, w.y, w.str, w.concept]);
				set(6, k, [w.l1, w.l2, w.age, w.fade]);
				set(7, k, [wordWidths[w.concept] ?? 1, 0, 0, 0]);
			});
			texture.needsUpdate = true;
		},
	};
}
