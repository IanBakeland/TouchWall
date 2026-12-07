// Per-frame hand data for the shaders: which material each hand shows, the bridges between
// people and the floating innovation words. The CHOP part of Particle_Web_v28 between
// touch_input and the particle shaders:
//   script_reveal   -> materials.js     script_touch_vel -> touch.js (vx, vy)
//   script_connect  -> links.js         script_concepts  -> words.js
//
// Everything reaches the GPU through one small float texture (like zoneData in zones.js),
// read with textureLoad(), one column per hand / link / word:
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
import { createMaterials, nearestPid } from './materials.js';
import { createLinks } from './links.js';
import { createWords } from './words.js';

const WIDTH = MAX_TOUCHES;
const ROWS = 8;

// library = { photos, groups, concepts }, wordWidths[concept id] = text width 0..1
export function createNetwork({ library, wordWidths }) {
	const data = new Float32Array(WIDTH * ROWS * 4);
	const texture = new THREE.DataTexture(data, WIDTH, ROWS, THREE.RGBAFormat, THREE.FloatType);
	texture.minFilter = THREE.NearestFilter;
	texture.magFilter = THREE.NearestFilter;
	texture.needsUpdate = true;

	const materials = createMaterials(MAX_TOUCHES);
	const links = createLinks();
	const words = createWords({ concepts: library.concepts, photos: library.photos });
	const set = (row, col, values) => data.set(values, (row * WIDTH + col) * 4);

	return {
		texture,

		// slots = touch slots (touch.js), now = wall clock (s), time = flow time,
		// wall = visible wall {x, y} (m), cfg = { field, reveal, connect, concepts } (config.js)
		update({ dt, now, time, slots, wall, cfg }) {
			// a new hand forms the innovation of a word it touches, else the nearest material
			const choose = (x, y, inUse) => {
				const cid = cfg.concepts.on ? words.hitConcept(x, y, cfg.concepts.textHeight) : -1;
				if (cid >= 0) return words.bestMaterial(cid, inUse);
				return nearestPid(x, y, inUse, { field: cfg.field, wall, time, library });
			};
			// the call to touch (invite.js) is not a hand: it gets no material
			const real = slots.map((sl) => (sl.invite ? { ...sl, s: 0 } : sl));
			const hands = materials(real, now, cfg.reveal.release, choose);
			const bridges = links(dt, hands, cfg.connect);
			const floating = words.update(dt, now, hands, wall, cfg);

			hands.forEach((h, k) => {
				set(0, k, [h.x, h.y, h.s, h.pid]);
				set(1, k, [h.age, h.rel, 0, 0]);
				set(2, k, [slots[k].vx, slots[k].vy, 0, 0]);
			});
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
