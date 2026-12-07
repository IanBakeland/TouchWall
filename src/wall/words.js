// Innovation network: which innovation names float on the wall, where, and for how long.
// Port of /project1/particle_field/script_concepts (Particle_Web_v28); the particles that
// draw the words are in concepts.js + shaders/concepts.wgsl.
//
// Words (concepts.csv): one row per innovation, its name, its group and its title words;
// concept id == the innovation's own photo id.
//   ambient     with nobody at the wall, now and then one word (at most two at once)
//               emerges somewhere in the web, floats for a while and dissolves again
//   interaction for every material a hand holds, its own name is drawn in from the web
//               just above it, and the most related other innovations (same group, shared
//               title words) emerge one by one around it, each in free space; one that fits
//               two materials is placed between them
//   touch       touching a floating word forms exactly that innovation (hitConcept +
//               bestMaterial, used by materials.js)
//   leaving     a word whose materials are gone dissolves slowly
//
// Plain logic without three.js, so it runs (and is tested) in Node too.

import { hashU } from './materials.js';
import { isHeld } from './links.js';

export const MAX_WORDS = 6;     // must match MAX_WORDS in shaders/concepts.wgsl
const PER_MATERIAL = 2;         // related innovations per material

// rnd() of concepts.wgsl (its own salt), so word curves here match the shader
const rndC = (i, salt) =>
	hashU((Math.imul(i, 0x9e3779b9) ^ hashU((Math.imul(salt, 0x85ebca6b) + 0x13579bd) >>> 0)) >>> 0) / 4294967295;

const newWord = () => ({ x: 0, y: 0, str: 0, on: false, concept: 0, l: [-1, -1], age: 0,
	ambient: false, own: false, until: 0, delay: 0, offAt: null });

// concepts = library.concepts, photos = library.photos, random = 0..1 generator (tests)
export function createWords({ concepts, photos, random = Math.random }) {
	const words = Array.from({ length: MAX_WORDS }, newWord);
	let heldKey = null;
	let nextAmbient = null;
	const uniform = (a, b) => a + (b - a) * random();

	// How well innovation c relates to material pid.
	function score(c, pid) {
		const p = photos[pid];
		if (!p) return 0;
		if (c.id === pid) return -9; // never the material's own name
		const titleWords = `${p.title} ${p.category}`.toUpperCase().replace(/[^\p{L}\p{N}]/gu, ' ').split(/\s+/);
		let sc = c.groups.has(p.group) ? 1 : 0;
		for (const k of c.keys) if (titleWords.includes(k)) sc += 1.5;
		return sc + 0.01 * ((c.id * 7 + pid * 13) % 17); // stable variety among equals
	}

	return {
		words,

		// hands = materials.js output, now = wall clock (s), wall = visible wall {x, y} (m),
		// cfg = { concepts, reveal } from config.js. Returns the word slots.
		update(dt, now, hands, wall, cfg) {
			const { concepts: cc, reveal: rc } = cfg;
			const W = wall.x;
			const H = wall.y;
			const S = Math.min(rc.size, Math.min(W, H) * 0.95);
			const wordLen = (cid) => cc.textHeight * 0.36 * concepts[cid].name.length; // capitals ~0.36 x height

			// where a hand's material sits (as in reveal.wgsl)
			const shapeCentre = (h) => [
				Math.min(Math.max(h.x, -W / 2 + S / 2), W / 2 - S / 2),
				Math.min(Math.max(h.y + rc.lift * S, -H / 2 + S / 2), H / 2 - S / 2),
			];

			// how free a spot is (bigger = better)
			const clearance = (x, y, cid, mats, skip) => {
				const half = wordLen(cid) / 2;
				if (Math.abs(x) + half > W / 2 - 0.05 || Math.abs(y) > H / 2 - 0.15) return -1;
				let best = 9;
				for (const [mx, my] of mats) {
					const dx = Math.max(Math.abs(x - mx) - half - rc.size * 0.45, 0);
					const dy = Math.max(Math.abs(y - my) - rc.size * 0.45, 0);
					best = Math.min(best, Math.hypot(dx, dy));
				}
				words.forEach((w, k) => {
					if (k === skip || (w.str <= 0 && !w.on)) return;
					const dx = Math.max(Math.abs(x - w.x) - half - wordLen(w.concept) / 2, 0);
					const dy = Math.max(Math.abs(y - w.y) - 0.18, 0);
					best = Math.min(best, Math.hypot(dx, dy) * 1.5);
					if (Math.abs(y - w.y) < 0.25) best *= 0.6; // avoid words lining up in a row
				});
				return best;
			};

			// a material's own name: centred just above its silhouette, inside the wall
			const ownSpot = ([mx, my], cid) => {
				const top = H / 2 - cc.textHeight * 1.3 * 1.2;
				const half = (wordLen(cid) * 1.3) / 2 + 0.1;
				return [Math.min(Math.max(mx, -W / 2 + half), W / 2 - half), Math.min(my + S * 0.42, top)];
			};

			// a free spot near the anchor material(s); a little chance keeps it asymmetrical
			const place = (cid, anchors, mats, skip) => {
				let cands;
				if (anchors.length === 2) {
					const mx = (anchors[0][0] + anchors[1][0]) / 2;
					const my = (anchors[0][1] + anchors[1][1]) / 2;
					cands = [0, 0.55, -0.55, 0.9, -0.9].map((d) => [mx, my + d]);
				} else {
					const [ax, ay] = anchors[0];
					cands = [];
					for (const r of [1.35, 1.7, 2.1]) {
						for (let k = 0; k < 16; k++) {
							const a = (k / 16) * Math.PI * 2 + 0.2;
							cands.push([ax + Math.cos(a) * r, ay + Math.sin(a) * r * 0.45]);
						}
					}
				}
				return maxBy(cands, ([x, y]) => clearance(x, y, cid, mats, skip) * uniform(0.8, 1));
			};

			if (nextAmbient === null) nextAmbient = now + 3;
			const held = hands.map((h, i) => (isHeld(h) ? i : -1)).filter((i) => i >= 0);
			const mats = new Map(held.map((i) => [i, shapeCentre(hands[i])]));
			const alive = (w) => w.on || w.str > 0;

			// --- interactive words: rebuild when the held materials change ---
			const key = JSON.stringify(held.map((i) => [i, hands[i].pid]));
			if (key !== heldKey) {
				heldKey = key;
				const shown = new Set(held.map((i) => hands[i].pid));
				const want = new Map(); // concept id -> [hand slots]
				for (const i of held) {
					const pid = hands[i].pid;
					const ranked = concepts.filter((c) => !shown.has(c.id)).sort((a, b) => score(b, pid) - score(a, pid));
					for (const c of ranked.slice(0, PER_MATERIAL)) {
						if (!want.has(c.id)) want.set(c.id, []);
						want.get(c.id).push(i);
					}
				}
				const order = [...want].sort((a, b) => b[1].length - a[1].length).slice(0, Math.max(0, MAX_WORDS - held.length));
				const own = new Map(held.map((i) => [hands[i].pid, i])); // every material's own name
				const wanted = new Set([...order.map(([cid]) => cid), ...own.keys()]);
				for (const w of words) if (w.on && !w.ambient && !wanted.has(w.concept)) w.on = false;

				for (const [cid, hs] of own) {
					const links = [hs, -2]; // l2 = -2 marks the material's own name
					const [x, y] = ownSpot(mats.get(hs), cid);
					const existing = words.findIndex((w) => w.concept === cid && alive(w));
					const fresh = { ...newWord(), x, y, on: true, concept: cid, l: links, own: true, delay: 2 };
					if (existing >= 0 && words[existing].own && words[existing].l[0] === hs) {
						Object.assign(words[existing], { on: true, ambient: false, x, y });
						continue;
					}
					if (existing >= 0) { // still floating as another word: gather it again
						words[existing] = fresh;
						continue;
					}
					const free = firstIndex(words, (w) => w.str <= 0 && !w.on)
						?? firstIndex(words, (w) => w.ambient)
						?? firstIndex(words, (w) => !w.own && !wanted.has(w.concept));
					if (free !== undefined) words[free] = fresh;
				}

				let nNew = 0;
				for (const [cid, slots] of order) {
					const links = [...slots, -1, -1].slice(0, 2);
					const anchors = slots.slice(0, 2).map((s) => mats.get(s));
					const existing = words.findIndex((w) => w.concept === cid && alive(w));
					if (existing >= 0) {
						const w = words[existing];
						Object.assign(w, { on: true, ambient: false, own: false });
						if (w.l[0] !== links[0] || w.l[1] !== links[1]) {
							w.l = links;
							[w.x, w.y] = place(cid, anchors, [...mats.values()], existing);
						}
						continue;
					}
					const free = firstIndex(words, (w) => w.str <= 0 && !w.on) ?? firstIndex(words, (w) => w.ambient);
					if (free === undefined) break;
					const [x, y] = place(cid, anchors, [...mats.values()], free);
					// one by one, after the own name
					words[free] = { ...newWord(), x, y, on: true, concept: cid, l: links, delay: 3.5 + nNew * cc.stagger };
					nNew++;
				}
			}

			// --- ambient: now and then a single word floats through the web ---
			const nAmbient = words.filter((w) => w.ambient && w.on).length;
			if (!held.length && now > nextAmbient && nAmbient < 2) {
				const free = firstIndex(words, (w) => w.str <= 0 && !w.on);
				if (free !== undefined) {
					const cid = Math.floor(random() * concepts.length);
					if (!words.some((w) => w.concept === cid && alive(w))) {
						const cands = Array.from({ length: 20 }, () => [uniform(-W / 2 + 1.2, W / 2 - 1.2), uniform(-H / 2 + 0.35, H / 2 - 0.35)]);
						const [x, y] = maxBy(cands, ([px, py]) => clearance(px, py, cid, [], undefined));
						words[free] = { ...newWord(), x, y, on: true, concept: cid, ambient: true, until: now + cc.ambientLife };
					}
				}
				nextAmbient = now + cc.ambientGap * uniform(0.7, 1.3);
			}
			for (const w of words) if (w.ambient && w.on && (now > w.until || held.length)) w.on = false;

			// --- fade in / out ---
			const up = 1 / Math.max(cc.fadeIn, 0.1);
			const down = 1 / Math.max(cc.fadeOut, 0.1);
			for (const w of words) {
				// remember when a word started to dissolve (drives its break-up)
				if (w.on) w.offAt = null;
				else if (w.offAt === null && w.str > 0) w.offAt = now;
				if (w.on) {
					w.delay = Math.max(0, w.delay - dt);
					if (w.delay <= 0) {
						w.str = Math.min(1, w.str + dt * up);
						w.age += dt;
					}
				} else {
					w.str = Math.max(0, w.str - dt * down);
					w.age += dt;
					if (w.str <= 0) w.l = [-1, -1];
				}
				// links only while their material is still held
				if (w.on) w.l = w.l.map((s) => (held.includes(s) || s === -2 ? s : -1));
			}

			return words.map((w) => ({
				x: w.x,
				y: w.y,
				str: cc.on ? w.str : 0,
				concept: w.concept,
				l1: w.l[0],
				l2: w.l[1],
				age: w.age,
				fade: !w.on && w.offAt !== null && w.str > 0 ? now - w.offAt : 0,
			}));
		},

		// Concept id of a visible word touched at (x, y), or -1. The word dissolves into the
		// innovation that forms there. textHeight = config.concepts.textHeight.
		hitConcept(x, y, textHeight, reach = 0.45) {
			let best = reach;
			let bestK = -1;
			words.forEach((w, k) => {
				if (w.str < 0.05) return; // any word you can still see, also while it fades
				const d = Math.min(...wordPoints(k, w, textHeight * 0.36 * concepts[w.concept].name.length)
					.map(([px, py]) => Math.hypot(x - px, y - py)));
				if (d < best) { best = d; bestK = k; }
			});
			if (bestK < 0) return -1;
			words[bestK].on = false;
			return words[bestK].concept;
		},

		// The innovation of a touched name (concept id == photo id); if that one is already
		// on the wall, one of its closest relatives that is not shown yet.
		bestMaterial(cid, exclude) {
			if (!exclude.has(cid)) return cid;
			const c = concepts[cid];
			const ranked = photos.map((p) => p.id).sort((a, b) => score(c, b) - score(c, a));
			const notShown = (p) => !exclude.has(p);
			const top = ranked.slice(0, 12).filter(notShown);
			const pool = (top.length ? top : ranked.filter(notShown)).slice(0, 4);
			return pool.length ? pool[Math.floor(random() * pool.length)] : ranked[0];
		},
	};
}

// Points along the current text of word slot k, as concepts.wgsl moves it.
function wordPoints(slot, w, len) {
	const wk = slot * 7 + w.concept * 13;
	const ang = (rndC(wk, 70) - 0.5) * 0.7;
	const dx = Math.cos(ang);
	const dy = Math.sin(ang);
	const Lp = 3.2;
	const A = [w.x - (dx * Lp) / 2, w.y - (dy * Lp) / 2];
	const D = [w.x + (dx * Lp) / 2, w.y + (dy * Lp) / 2];
	const b1 = (rndC(wk, 71) - 0.5) * 0.8;
	const b2 = (rndC(wk, 72) - 0.5) * 0.8;
	const B = [A[0] + (D[0] - A[0]) * 0.33 - dy * b1, A[1] + (D[1] - A[1]) * 0.33 + dx * b1];
	const C = [A[0] + (D[0] - A[0]) * 0.66 - dy * b2, A[1] + (D[1] - A[1]) * 0.66 + dx * b2];
	const prog = 0.5 + 0.3 * Math.sin(w.age * 0.11 - 1.5708);
	return Array.from({ length: 9 }, (_, k) => {
		const u = Math.min(Math.max(prog + (k / 8 - 0.5) * (len / Lp), 0), 1);
		const v = 1 - u;
		const bez = (i) => v ** 3 * A[i] + 3 * v * v * u * B[i] + 3 * v * u * u * C[i] + u ** 3 * D[i];
		return [bez(0), bez(1) - 0.1]; // measured in TouchDesigner: letters sit ~10 cm lower
	});
}

const maxBy = (list, f) => list.reduce((best, p) => {
	const v = f(p);
	return v > best.v ? { p, v } : best;
}, { p: list[0], v: -Infinity }).p;

const firstIndex = (list, pred) => {
	const i = list.findIndex(pred);
	return i >= 0 ? i : undefined;
};
