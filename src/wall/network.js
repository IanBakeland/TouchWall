// Per-frame hand data for the shaders: which material each hand shows, the bridges between
// people and the floating innovation words. The CHOP part of Particle_Web_Final between
// touch_input and the particle shaders:
//   script_reveal   -> materials.js     script_touch_vel -> touch.js (vx, vy)
//   phone_link (ForcedPid) -> a phone's product is a hand with that exact photo
//   script_connect  -> links.js         script_concepts  -> words.js (-> words.wgsl)
//
// Everything reaches the GPU through one small float texture (like zoneData in zones.js),
// read with textureLoad(), one column per hand / link / word. Material slots 0..reveal.hands-1
// hold the materials (materials.js); the rest of rows 0..1 stays empty (photo id -1). Row 2
// is per touch slot (it pairs with the touch uniforms).
//   row 0  slot k = (x, y, strength, photo id or -1)        uReveal
//   row 1  slot k = (age (s), rel (s), tilt x, tilt y)        uRevealAge + a phone's tilt (-1..1)
//   row 2  hand k = (vx, vy (m/s), wake strength, wake radius (m))  uTouchV + glsl_sim's wake
//   row 3  link k = (x1, y1, x2, y2)                          uLinkA
//   row 4  link k = (strength, 0, 0, 0)                       uLinkB
//   row 5  word k = (x, y, angle, bend)                       uWA (glsl_words)
//   row 6  word k = (alpha, concept id, length (m), own)      uWB
// The call to touch's instruction (invite.js) is HTML on top (overlay.js); here the other
// words only make room for it.

import * as THREE from 'three/webgpu';
import { MAX_TOUCHES, reveal as revealConfig } from '../shared/config.js';
import { createMaterials, matchPid, shapeSize } from './materials.js';
import { createLinks } from './links.js';
import { createWords } from './words.js';

const WIDTH = MAX_TOUCHES;
const ROWS = 7;
const NO_HAND = { x: 0, y: 0, s: 0, pid: -1, age: 0, rel: 0 };
const PUSH_RIM = 1.45;  // the call to touch's ragged rim reaches out to this x its radius (particles.wgsl)
const PUSH_EASE = 0.5;  // seconds: time constant of a material moving aside, about the web's springs
const WAKE_RADIUS = 0.45; // m: the spread of a hand's wake, a constant in glsl_sim (sim.wgsl reads it here)

// library = { photos, groups, concepts }, colours = colors.csv rows (the products' own
// colours), look = { photos, cuts, size }: photo thumbnails (photos.js), for the colour the
// web shows where a hand lands
export function createNetwork({ library, colours, look }) {
	const data = new Float32Array(WIDTH * ROWS * 4);
	const texture = new THREE.DataTexture(data, WIDTH, ROWS, THREE.RGBAFormat, THREE.FloatType);
	texture.minFilter = THREE.NearestFilter;
	texture.magFilter = THREE.NearestFilter;
	texture.needsUpdate = true;

	const materials = createMaterials(Math.min(revealConfig.hands, MAX_TOUCHES));
	// One touch is enough: every touch is a "tap" that stays tapHold seconds after the hand
	// left, at the spot where it was. A tap per touch, not per slot: a slot freed by a lifted
	// hand can carry a new touch elsewhere while the old material still stands. A touch too
	// close to another tap (reveal.gap) starts none, so two materials and their names never
	// overlap, until that tap has less than reveal.takeOver seconds left; a hand that stays
	// keeps trying, so it then gets its own material.
	const taps = new Map(); // tap id -> { x, y, until }
	const slotTap = new Array(MAX_TOUCHES).fill(-1);
	const prevS = new Array(MAX_TOUCHES).fill(0);
	let nextTap = 0;
	const links = createLinks();
	const words = createWords({ concepts: library.concepts, photos: library.photos, groups: library.groups });
	const set = (row, col, values) => data.set(values, (row * WIDTH + col) * 4);
	const pushX = new Array(WIDTH).fill(0); // per material slot: how far the call to touch moved it aside (m)

	return {
		texture,

		// slots = touch slots (touch.js), phones = zone slots (zones.js), now = wall clock (s),
		// time = flow time, wall = visible wall {x, y} (m), invite = the call to touch
		// { x, y, s, r, text } (invite.js) or null, cfg = { field, reveal, connect, concepts, zones } (config.js).
		update({ dt, now, time, slots, phones, wall, invite = null, cfg }) {
			// a phone's product is formed exactly; a new hand forms the innovation of a word it
			// touches, else a material in the colour of the web there
			const choose = (x, y, inUse, hand) => {
				if (hand.pid >= 0) return hand.pid;
				const cid = cfg.concepts.on ? words.hitConcept(x, y) : -1;
				if (cid >= 0) return words.bestMaterial(cid, inUse);
				return matchPid(x, y, inUse, { field: cfg.field, wall, time, library, look, colours });
			};
			const S = shapeSize(cfg.reveal.size, wall);
			const crowded = (sl) => [...taps.values()].some((t) => t.until - now > cfg.reveal.takeOver
				&& Math.hypot(t.x - sl.x, t.y - sl.y) < S * cfg.reveal.gap);
			// every tap and every phone product is a hand
			slots.forEach((sl, i) => {
				if (sl.s > 0 && prevS[i] <= 0) slotTap[i] = -1;   // a new touch: a new tap
				const holding = sl.s > 0 && sl.s >= prevS[i];      // fading out = the hand left
				if (holding && (taps.has(slotTap[i]) || !crowded(sl))) {
					if (!taps.has(slotTap[i])) slotTap[i] = nextTap++;
					// The tap stays where the finger first landed: a swipe only moves the particles
					// (the wake, row 2), it never forms new materials along its way.
					const first = taps.get(slotTap[i]) ?? sl;
					taps.set(slotTap[i], { x: first.x, y: first.y, until: now + cfg.reveal.tapHold });
				}
				prevS[i] = sl.s;
			});
			for (const [id, tap] of taps) if (now > tap.until) taps.delete(id);
			const hands = [
				...[...taps].map(([id, t]) => ({ key: `t${id}`, x: t.x, y: t.y, s: 1, pid: -1 })),
				...phones.flatMap((z) => (z.s > 0 && z.product >= 0
					? [{ key: `p${z.slot}:${z.product}`, x: z.x, y: z.y, s: z.s, pid: z.product, tx: z.tx, ty: z.ty }] : [])),
			];
			const mats = materials(hands, now, dt, { releaseTime: cfg.reveal.release, size: S }, choose);
			// When the web tears open for someone (invite.js), a material standing there moves
			// aside, out past the rim, with its name and bridges, and back once the hole closes.
			// Eased like the web's springs, so it goes with the particles; the material's
			// particles follow its position (reveal.wgsl). Sideways only: the hole is nearly as
			// tall as the wall. Towards the nearer side, unless there is more room on the other;
			// never off the wall (reveal.wgsl would clamp it back anyway).
			const ease = 1 - Math.exp(-dt / PUSH_EASE);
			mats.forEach((m, k) => {
				let want = 0;
				if (invite?.s > 0 && m.pid >= 0) {
					const clear = invite.r * PUSH_RIM + S / 2;
					const dx = m.x - invite.x;
					if (Math.abs(dx) < clear && Math.abs(m.y + cfg.reveal.lift * S - invite.y) < clear) {
						const lim = wall.x / 2 - S / 2;
						let side = dx >= 0 ? 1 : -1;
						const room = (sd) => lim - sd * invite.x;
						if (room(side) < clear && room(-side) > room(side)) side = -side;
						want = invite.s * (Math.min(Math.max(invite.x + side * clear, -lim), lim) - m.x);
					}
				}
				pushX[k] = m.pid >= 0 ? pushX[k] + (want - pushX[k]) * ease : 0;
				m.x += pushX[k];
			});
			const bridges = links(dt, mats, cfg.connect);
			const floating = words.update({ dt, now, time, hands: mats, phones, wall, cfg });
			// the words fade while they pass through the hole, so the instruction stands alone there
			if (invite?.text > 0) {
				for (const w of floating) {
					if (Math.hypot(w.x - invite.x, w.y - invite.y) < invite.r * 1.5) w.alpha *= 1 - invite.text;
				}
			}

			for (let k = 0; k < WIDTH; k++) {
				const h = mats[k] ?? NO_HAND;
				set(0, k, [h.x, h.y, h.s, h.pid]);
				set(1, k, [h.age, h.rel, h.tx ?? 0, h.ty ?? 0]);
				// per touch slot: the wake in sim.wgsl, as strong as the touch
				set(2, k, [slots[k].vx, slots[k].vy, slots[k].s, WAKE_RADIUS]);
			}
			bridges.forEach((L, k) => {
				set(3, k, L.pos);
				set(4, k, [L.str, 0, 0, 0]);
			});
			floating.forEach((w, k) => {
				set(5, k, [w.x, w.y, w.ang, w.bend]);
				set(6, k, [w.alpha, w.concept, w.len, w.own]);
			});
			texture.needsUpdate = true;
		},
	};
}
