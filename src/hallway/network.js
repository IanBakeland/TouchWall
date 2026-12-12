// Hand data for the hallway: people instead of touches, for the touch wall's own shaders
// (createEngine({ network }), src/wall/engine.js). Same texture and rows as src/wall/network.js:
// someone who stands still is a hand that forms a material (materials.js), someone walking
// past only leaves a wake (row 2), two people with a material grow a bridge (links.js). No
// phones, no taps that stay, no words: rows 5 and 6 stay empty.

import * as THREE from 'three/webgpu';
import { MAX_TOUCHES } from '../shared/config.js';
import { createMaterials, matchPid, shapeSize } from '../wall/materials.js';
import { createLinks } from '../wall/links.js';
import { CFG } from './config.js';

const ROWS = 7; // as src/wall/network.js: words.wgsl reads rows 5 and 6 (here always 0)
const NO_HAND = { x: 0, y: 0, s: 0, pid: -1, age: 0, rel: 0 };

// library, colours, look: as src/wall/network.js (engine.js passes them)
export function createNetwork({ library, colours, look }) {
	const data = new Float32Array(MAX_TOUCHES * ROWS * 4);
	const texture = new THREE.DataTexture(data, MAX_TOUCHES, ROWS, THREE.RGBAFormat, THREE.FloatType);
	texture.minFilter = THREE.NearestFilter;
	texture.magFilter = THREE.NearestFilter;
	texture.needsUpdate = true;

	let materials = null; // made on the first frame: reveal.hands comes from cfg
	const links = createLinks();
	const set = (row, col, values) => data.set(values, (row * MAX_TOUCHES + col) * 4);
	const pool = Array.from({ length: MAX_TOUCHES }, (_, k) => ({ key: k, x: 0, y: 0, s: 0, pid: -1 }));
	const hands = [];

	return {
		texture,

		// slots = the people as touch slots (main.js: x, y, s = gather, vx, vy, wind), the rest as
		// src/wall/network.js
		update({ dt, now, time, slots, wall, cfg }) {
			materials ??= createMaterials(Math.min(cfg.reveal.hands, MAX_TOUCHES));
			hands.length = 0;
			slots.forEach((sl, k) => {
				if (sl.s <= 0) return;
				const h = pool[k];
				h.x = sl.x;
				h.y = sl.y;
				h.s = sl.s;
				hands.push(h);
			});
			// a new material: one whose colours match the web where the person stands
			const choose = (x, y, inUse) => matchPid(x, y, inUse, { field: cfg.field, wall, time, library, look, colours });
			const size = shapeSize(cfg.reveal.size, wall);
			const mats = materials(hands, now, dt, { releaseTime: cfg.reveal.release, size }, choose);
			const bridges = links(dt, mats, cfg.connect);

			for (let k = 0; k < MAX_TOUCHES; k++) {
				const h = mats[k] ?? NO_HAND, sl = slots[k];
				set(0, k, [h.x, h.y, h.s, h.pid]);
				set(1, k, [h.age, h.rel, 0, 0]);
				set(2, k, [sl.vx, sl.vy, sl.wind, CFG.wakeRadius]); // a walker's wake, not a toucher's
			}
			for (let k = 0; k < bridges.length; k++) {
				set(3, k, bridges[k].pos);
				set(4, k, [bridges[k].str, 0, 0, 0]);
			}
			texture.needsUpdate = true;
		},
	};
}
