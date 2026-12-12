// Innovation names on the wall: solid words gliding through the web.
// Port of /project1/particle_field/script_concepts (Particle_Web_Final, v31). The words are
// drawn as clean text by words.wgsl (TD glsl_words), not built from particles, so they never
// disturb the web. Every word travels slowly along its own gently bending curve: it enters
// from beyond one edge of the wall (mostly near a corner), stays on the wall for a long time
// (Concept Speed) and leaves past another edge. The text follows the curve, a little bent.
//
//   ambient   with nobody at the wall a few innovation names drift through; each names a
//             photo one of the web's clouds is about to show and glides into that cloud just
//             when it appears (planWebWord)
//   related   when a material is held, its most related innovations enter from the edges too,
//             one by one
//   own name  when a material forms, its own name fades in just above it and stays while the
//             material is held; when the hand leaves it fades out
//   distance  every other word fades away while it passes a forming material (it keeps its
//             path), so the name at a material is the only one near it
//   touch     touching a drifting word forms exactly that innovation (hitConcept +
//             bestMaterial, used by network.js)
//
// Concepts (concepts.csv): one row per innovation; concept id == the innovation's photo id.
// Plain logic without three.js, so it runs (and is tested) in Node too.

import { isHeld } from './links.js';
import { shapeSize, webForm } from './materials.js';

export const MAX_WORDS = 6;  // must match MAX_WORDS in shaders/words.wgsl
const PER_MATERIAL = 2;      // related innovations per held material
export const MAX_AMBIENT = 3; // drifting words with nobody at the wall
const OWN_IN = 2.5;          // seconds for the own name to fade in
const OWN_OUT = 2.0;         // ... and out again
const OWN_DELAY = 1.2;       // after the material starts to form
const ARRIVE_PH = 0.06;      // cloud phase when a web word arrives (photo just appeared)
const LEAVE_PH = 0.55;       // ... and when it moves on (crossfade to the next photo)
const SIDES = 'llllrrrrtb';  // entry sides: mostly left and right

const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

// ------------------------------------------------------------------ curves --

function bez([A, B, C, D], u) {
	const v = 1 - u;
	return [0, 1].map((i) => v ** 3 * A[i] + 3 * v * v * u * B[i] + 3 * v * u * u * C[i] + u ** 3 * D[i]);
}

function bezD([A, B, C, D], u) {
	const v = 1 - u;
	const d1 = [0, 1].map((i) => 3 * v * v * (B[i] - A[i]) + 6 * v * u * (C[i] - B[i]) + 3 * u * u * (D[i] - C[i]));
	const d2 = [0, 1].map((i) => 6 * v * (C[i] - 2 * B[i] + A[i]) + 6 * u * (D[i] - 2 * C[i] + B[i]));
	return [d1, d2];
}

// cumulative arc length at u = k / n along a cubic curve
function arcTable(P, n = 32) {
	const out = [0];
	let prev = bez(P, 0);
	for (let k = 1; k <= n; k++) {
		const q = bez(P, k / n);
		out.push(out[k - 1] + Math.hypot(q[0] - prev[0], q[1] - prev[1]));
		prev = q;
	}
	return out;
}

// curve parameter u at arc length d
function uAt(tab, d) {
	const n = tab.length - 1;
	if (d <= 0) return 0;
	if (d >= tab[n]) return 1;
	let lo = 0;
	let hi = n;
	while (hi - lo > 1) {
		const m = (lo + hi) >> 1;
		if (tab[m] < d) lo = m;
		else hi = m;
	}
	return (lo + (d - tab[lo]) / Math.max(tab[hi] - tab[lo], 1e-9)) / n;
}

// distance after t seconds of a ride of length L in T seconds, from speed v0 to v1
function hermite(T, L, v0, v1, t) {
	const x = clamp(t / Math.max(T, 1e-3), 0, 1);
	const x2 = x * x;
	const x3 = x2 * x;
	return (x3 - 2 * x2 + x) * T * v0 + (-2 * x3 + 3 * x2) * L + (x3 - x2) * T * v1;
}

// readable text angle along a path direction, and the bend of the line
function pose(d1, d2) {
	let ang = Math.atan2(d1[1], d1[0]);
	const flip = Math.abs(ang) > Math.PI / 2;
	if (flip) ang += ang < 0 ? Math.PI : -Math.PI;
	ang = clamp(ang, -0.45, 0.45);
	const sp = Math.hypot(d1[0], d1[1]) + 1e-6;
	const kappa = (d1[0] * d2[1] - d1[1] * d2[0]) / sp ** 3;
	return [ang, clamp(kappa * 0.5, -0.18, 0.18) * (flip ? -1 : 1)];
}

// concepts = library.concepts, photos = library.photos, groups = library.groups,
// random = 0..1 generator (tests)
export function createWords({ concepts, photos, groups, random = Math.random }) {
	const words = new Array(MAX_WORDS).fill(null);
	const st = { held: null, nextAmbient: null, related: [], clearMem: new Map(), recent: [] };
	let h = 0.24;              // Concept Text Height of the last update
	let view = { W: 6, H: 2.5 };
	const uniform = (a, b) => a + (b - a) * random();
	const choice = (list) => list[Math.floor(random() * list.length)];
	// the words of every photo's title and category, for score(): split once, not per comparison
	const titleWords = photos.map((p) => `${p.title} ${p.category}`.toUpperCase()
		.replace(/[^\p{L}\p{N}]/gu, ' ').split(/\s+/));

	// text_concept: Helvetica Bold, lowercase, in a slice that is Concept Text Height tall
	// (measured: 0.28 slice heights per character)
	const wordLen = (cid) => h * 0.28 * concepts[cid].name.length + h * 0.2;

	// How well innovation c relates to material pid.
	function score(c, pid) {
		const p = photos[pid];
		if (!p) return 0;
		if (c.id === pid) return -9; // the own name is handled separately
		let sc = c.groups.has(p.group) ? 1 : 0;
		for (const k of c.keys) if (titleWords[pid].includes(k)) sc += 1.5;
		return sc + 0.01 * ((c.id * 7 + pid * 13) % 17); // stable variety among equals
	}

	// a point beyond one edge of the wall, near C
	function edgePoint(side, C, half) {
		const { W, H } = view;
		if (side === 'l' || side === 'r') {
			const y = clamp(C[1] + uniform(-0.9, 0.9), -H / 2 + H * 0.1, H / 2 - H * 0.1);
			return [side === 'l' ? -W / 2 - half : W / 2 + half, y];
		}
		const x = clamp(C[0] + uniform(-2, 2), -W / 2 + W * 0.1, W / 2 - W * 0.1);
		return [x, side === 'b' ? -H / 2 - 0.35 : H / 2 + 0.35];
	}

	// a slow curve from beyond one edge (mostly near a corner) to beyond another
	function edgePath(cid) {
		const { W, H } = view;
		const half = wordLen(cid) / 2 + 0.3;
		const [L, R, B, T] = [-W / 2, W / 2, -H / 2, H / 2];
		const point = (side) => {
			const corner = random() < 0.7;
			if (side === 'l' || side === 'r') {
				const y = corner
					? choice([B + H * uniform(0.08, 0.3), T - H * uniform(0.08, 0.3)])
					: uniform(B + H * 0.15, T - H * 0.15);
				return [side === 'l' ? L - half : R + half, y];
			}
			const x = corner
				? choice([L + W * uniform(0.05, 0.25), R - W * uniform(0.05, 0.25)])
				: uniform(L + W * 0.2, R - W * 0.2);
			return [x, side === 'b' ? B - 0.35 : T + 0.35];
		};
		const start = choice(SIDES);
		const lr = start === 'l' || start === 'r';
		let end;
		if (lr) end = random() < 0.75 ? (start === 'l' ? 'r' : 'l') : choice('tb');
		else end = choice('lr');
		const A = point(start);
		let D = point(end);
		if (lr && (end === 'l' || end === 'r') && Math.abs(A[1] - D[1]) < H * 0.25) {
			D = [D[0], A[1] + (A[1] < 0 ? H * 0.35 : -H * 0.35)]; // a real diagonal, corner to corner
		}
		const dx = D[0] - A[0];
		const dy = D[1] - A[1];
		const n = Math.hypot(dx, dy) + 1e-6;
		const [px, py] = [-dy / n, dx / n];
		const b1 = uniform(-0.8, 0.8);
		const b2 = uniform(-0.8, 0.8);
		return [A, [A[0] + dx * 0.33 + px * b1, A[1] + dy * 0.33 + py * b1],
			[A[0] + dx * 0.66 + px * b2, A[1] + dy * 0.66 + py * b2], D];
	}

	// closest distance between two words, each taken as a line along its angle
	function wordGap(a, b) {
		const pts = (w) => {
			const L = wordLen(w.cid);
			return [-0.5, -0.25, 0, 0.25, 0.5].map((t) => [w.x + Math.cos(w.ang) * L * t, w.y + Math.sin(w.ang) * L * t]);
		};
		const pb = pts(b);
		let best = Infinity;
		for (const [x1, y1] of pts(a)) for (const [x2, y2] of pb) best = Math.min(best, Math.hypot(x1 - x2, y1 - y2));
		return best;
	}

	// Inside an active filter zone the zone's subcategory takes over (groupPid).
	function zonePid(F, n, C, phones, zoneRadius) {
		for (const z of phones) {
			if (z.s > 0.5 && Math.hypot(C[0] - z.x, C[1] - z.y) / Math.max(zoneRadius, 1e-3) < 0.6) {
				const g = groups[clamp(z.group, 0, groups.length - 1)];
				return g.start + ((F.seq + n * 3) % Math.max(g.count, 1));
			}
		}
		return null;
	}

	// ---- words that follow the web ----
	// The web's photo clouds are deterministic (makeForm in particles.wgsl), so we know where
	// every cloud is and which photo it shows, also ahead of time. An ambient word names a
	// photo that a cloud is about to show: it enters from an edge, glides into that cloud just
	// as the photo appears, slows down (but never stops) while the photo is visible, and
	// travels on past another edge.
	function planWebWord(avoid, clear, ctx) {
		const { field, time, now, S, cc, phones, zoneRadius } = ctx;
		const flow = field.flowSpeed;
		if (flow <= 0.01) return null;
		const { W, H } = view;
		const cycle = Math.max(field.imageCycle, 1);
		const nForms = Math.max(1, Math.min(8, Math.floor(field.blobs)));
		const nPhotos = Math.max(photos.length, 1);
		const form = (k, t) => webForm(k, t, field, view.wall, nPhotos);
		const speed = Math.max(cc.speed, 0.02);
		const taken = new Set(words.filter((w) => w?.kind === 'drift' && w.on).map((w) => w.form ?? -1));
		const opts = [];
		for (let k = 0; k < nForms; k++) {
			if (taken.has(k)) continue;
			for (let tries = 0; tries < 3; tries++) {
				const side = choice(SIDES);
				const F0 = form(k, time);
				// rough approach length from that side, then the exact arrival moment
				const A = edgePoint(side, F0.c, 1);
				const d = Math.hypot(F0.c[0] - A[0], F0.c[1] - A[1]);
				if (!(d > 1.2 && d < 4.5)) continue;
				const dmin = (1.6 * d) / (speed * 1.3);
				const dmax = (1.6 * d) / (speed * 0.75);
				const r25 = F0.ph + F0.step - time / cycle; // this cloud's cycle offset
				const n = Math.ceil((time + flow * dmin) / cycle + r25 - ARRIVE_PH);
				const twA = (n + ARRIVE_PH - r25) * cycle;
				const dl = (twA - time) / flow;
				if (dl > dmax) continue;
				const FA = form(k, twA + 1e-3);
				const C = FA.c;
				if (Math.abs(C[0]) > W / 2 - 0.4 || Math.abs(C[1]) > H / 2 - 0.25) continue;
				if ([...clear.values()].some((m) => Math.hypot(C[0] - m[0], C[1] - m[1]) < S * 0.6 + 1)) continue;
				const pid = zonePid(FA, n, C, phones, zoneRadius) ?? FA.pid;
				if (avoid.has(pid) || pid >= concepts.length) continue;
				opts.push({ k, side, pid, C, tArr: now + dl });
				break;
			}
		}
		if (!opts.length) return null;
		const { k, side, pid, C, tArr } = choice(opts);
		const half = wordLen(pid) / 2 + 0.3;
		const A = edgePoint(side, C, half);
		let end = { l: 'r', r: 'l', t: choice('lrb'), b: choice('lrt') }[side];
		if ((side === 'l' || side === 'r') && random() < 0.25) end = choice('tb');
		const D = edgePoint(end, C, half);
		const [ux, uy] = [C[0] - A[0], C[1] - A[1]];
		const n1 = Math.hypot(ux, uy) + 1e-6;
		const [vx, vy] = [D[0] - C[0], D[1] - C[1]];
		const n2 = Math.hypot(vx, vy) + 1e-6;
		let [tx, ty] = [ux / n1 + vx / n2, uy / n1 + vy / n2];
		const nt = Math.hypot(tx, ty) + 1e-6;
		[tx, ty] = [tx / nt, ty / nt]; // direction through the cloud
		const b1 = uniform(-0.4, 0.4);
		const P1 = [A, [A[0] + ux * 0.33 - (uy / n1) * b1, A[1] + uy * 0.33 + (ux / n1) * b1],
			[C[0] - tx * n1 * 0.33, C[1] - ty * n1 * 0.33], C];
		const linger = ((LEAVE_PH - ARRIVE_PH) * cycle) / flow;
		const P2 = [C, [C[0] + tx * n2 * 0.33, C[1] + ty * n2 * 0.33], [C[0] + vx * 0.66, C[1] + vy * 0.66], D];
		// one continuous glide: in at its own pace, slower (never still) through the cloud
		// while the photo shows, then back up to speed and out
		const v = speed * uniform(0.9, 1.1);
		const vC = 0.35 * v;
		const L1 = arcTable(P1);
		const L2 = arcTable(P2);
		const l1 = L1[L1.length - 1];
		const l2 = L2[L2.length - 1];
		const T1 = Math.max(tArr - now, 1);
		const vA = clamp((2 * l1) / T1 - vC, 0.3 * v, 2.5 * v);
		const Dl = Math.min(vC * linger, l2 * 0.4);
		const T3 = (2 * (l2 - Dl)) / (vC + v);
		return { kind: 'drift', mode: 'web', cid: pid, form: k, P: P1, P2, L1, L2, vA, vC, v, Dl,
			t0: now, tArr, tLeave: tArr + Dl / vC, tEnd: tArr + Dl / vC + T3, u: 0, dur: 1, alpha: 0,
			on: true, delay: 0, x: A[0], y: A[1], ang: 0, bend: 0, yield: 0, near: 0 };
	}

	// position and curve derivatives of a web word at time now: one smooth glide (speed
	// changes gently, never stops), through its cloud while it shows the photo
	function webPose(w, now) {
		if (now < w.tArr) {
			const T = Math.max(w.tArr - w.t0, 0.1);
			const u = uAt(w.L1, hermite(T, w.L1[w.L1.length - 1], w.vA, w.vC, now - w.t0));
			w.u = (0.45 * (now - w.t0)) / T;
			return [bez(w.P, u), ...bezD(w.P, u)];
		}
		let d;
		if (now < w.tLeave) d = w.vC * (now - w.tArr);
		else {
			const T3 = Math.max(w.tEnd - w.tLeave, 0.1);
			d = w.Dl + hermite(T3, w.L2[w.L2.length - 1] - w.Dl, w.vC, w.v, now - w.tLeave);
		}
		const u = uAt(w.L2, d);
		w.u = now >= w.tEnd ? 1 : 0.45 + 0.55 * Math.min((now - w.tArr) / Math.max(w.tEnd - w.tArr, 0.1), 1);
		return [bez(w.P2, u), ...bezD(w.P2, u)];
	}

	function newDrift(cid, speedCfg) {
		const P = edgePath(cid);
		const speed = Math.max(speedCfg, 0.02) * uniform(0.85, 1.15);
		const L = arcTable(P, 16);
		return { kind: 'drift', cid, P, u: 0, dur: L[L.length - 1] / speed, alpha: 0, on: true,
			delay: 0, x: P[0][0], y: P[0][1], ang: 0, bend: 0, yield: 0, near: 0 };
	}

	const newOwn = (cid, hand, spot) => ({ kind: 'own', cid, hand, spot, t: 0, phase: 'in', alpha: 0,
		on: true, delay: OWN_DELAY, x: spot[0], y: spot[1], ang: 0, bend: 0 });

	return {
		words,

		// hands = material slots (materials.js), phones = zone slots (zones.js), now = wall
		// clock (s), time = flow time, wall = visible wall {x, y} (m),
		// cfg = { field, reveal, concepts, zones } (config.js). Returns the MAX_WORDS slots
		// { x, y, ang, bend, alpha, concept, len, own } for words.wgsl.
		update({ dt, now, time, hands, phones = [], wall, cfg }) {
			const cc = cfg.concepts;
			h = cc.textHeight;
			view = { W: wall.x, H: wall.y, wall };
			const { W, H } = view;
			const S = shapeSize(cfg.reveal.size, wall);
			const shapeCentre = (x, y) => [
				clamp(x, -W / 2 + S / 2, W / 2 - S / 2),
				clamp(y + cfg.reveal.lift * S, -H / 2 + S / 2, H / 2 - S / 2),
			];
			// the own name: centred just above the material, fully on the wall
			const ownSpot = (mat, cid) => {
				const half = wordLen(cid) / 2 + 0.1;
				return [clamp(mat[0], -W / 2 + half, W / 2 - half), Math.min(mat[1] + S * 0.5 + h * 0.15, H / 2 - h * 0.6)];
			};
			if (st.nextAmbient === null) st.nextAmbient = now + 2;

			const held = [];
			hands.forEach((r, i) => {
				if (isHeld(r)) held.push(i);
			});
			const mats = new Map(held.map((i) => [i, shapeCentre(hands[i].x, hands[i].y)]));
			const ownWanted = new Map(held.map((i) => [i, hands[i].pid]));
			// words keep clear of a material while it forms, stays AND fades out
			hands.forEach((r, i) => {
				if (r.pid >= 0 && r.s > 0.05) st.clearMem.set(i, [shapeCentre(r.x, r.y), now]);
			});
			for (const [i, [, t0]] of st.clearMem) if (now - t0 > 5) st.clearMem.delete(i); // until fully faded
			const clear = new Map([...st.clearMem].map(([i, [c]]) => [i, c]));

			const busy = (cid) => words.some((w) => w && w.cid === cid && w.on);
			const freeSlot = (dropAmbient = false) => {
				const k = words.indexOf(null);
				if (k >= 0) return k;
				if (dropAmbient) { // make room: the drifting word furthest along fades out
					const cands = words.filter((w) => w.kind === 'drift' && w.on);
					if (cands.length) cands.reduce((a, b) => (b.u > a.u ? b : a)).on = false;
				}
				return -1;
			};
			const fadeOut = (w) => Object.assign(w, { phase: 'out', t: 0 });

			// --- own names: one per held material ---
			for (const [i, pid] of ownWanted) {
				const have = words.filter((w) => w?.kind === 'own' && w.hand === i && w.phase !== 'out');
				if (have.length && have[0].cid === pid) {
					have[0].spot = ownSpot(mats.get(i), pid);
					continue;
				}
				have.forEach(fadeOut);
				for (const w of words) if (w?.kind === 'drift' && w.cid === pid) w.on = false; // makes way
				const k = freeSlot(true);
				if (k >= 0) words[k] = newOwn(pid, i, ownSpot(mats.get(i), pid));
			}
			for (const w of words) { // material gone: its name fades out
				if (w?.kind === 'own' && w.phase !== 'out' && ownWanted.get(w.hand) !== w.cid) fadeOut(w);
			}

			// --- related innovations: enter from the edges, one by one ---
			const key = JSON.stringify([...ownWanted].sort((a, b) => a[0] - b[0]));
			if (key !== st.held) {
				st.held = key;
				const shown = new Set(ownWanted.values());
				const queue = [];
				for (const pid of ownWanted.values()) {
					const ranked = concepts.filter((c) => !shown.has(c.id)).sort((a, b) => score(b, pid) - score(a, pid));
					for (const c of ranked.slice(0, PER_MATERIAL)) if (!queue.includes(c.id)) queue.push(c.id);
				}
				st.related = queue.map((cid, n) => [cid, now + 4 + n * 5]);
			}
			const keep = [];
			for (const [cid, at] of st.related) {
				if (now < at) { keep.push([cid, at]); continue; }
				if (busy(cid)) continue;
				const k = freeSlot(true);
				if (k >= 0) words[k] = newDrift(cid, cc.speed);
				else keep.push([cid, now + 1]);
			}
			st.related = held.length ? keep : [];

			// --- ambient: a few names drift through the web ---
			const nDrift = words.filter((w) => w?.kind === 'drift' && w.on).length;
			if (now > st.nextAmbient && nDrift < (held.length ? 1 : MAX_AMBIENT)) {
				// a name of a photo that one of the web's clouds is about to show
				const avoid = new Set([...st.recent, ...ownWanted.values(), ...words.filter(Boolean).map((w) => w.cid)]);
				const k = freeSlot();
				const ctx = { field: cfg.field, time, now, S, cc, phones, zoneRadius: cfg.zones?.radius ?? 1 };
				const nw = k >= 0 ? planWebWord(avoid, clear, ctx) : null;
				if (nw) {
					words[k] = nw;
					st.recent.push(nw.cid);
					st.recent.splice(0, st.recent.length - 20);
					st.nextAmbient = now + cc.ambientGap * uniform(0.7, 1.3);
				} else {
					st.nextAmbient = now + 1; // no cloud fits right now: try again shortly
				}
			}

			// --- move ---
			words.forEach((w, k) => {
				if (!w) return;
				if (w.delay > 0) {
					w.delay -= dt;
					return;
				}
				if (w.kind === 'drift') {
					// a newer word that runs into another one slows down and turns almost transparent
					const hit = words.some((o, j) => j !== k && o && o.alpha >= 0.05 && !(o.delay > 0)
						&& !(o.kind === 'drift' && o.u < w.u) && wordGap(w, o) < h * 1.5);
					w.yield += ((hit ? 1 : 0) - w.yield) * Math.min(1, dt * (hit ? 4 : 1.2));
					let x;
					let y;
					let d1;
					let d2;
					if (w.mode === 'web') [[x, y], d1, d2] = webPose(w, now); // timed to its cloud
					else {
						w.u += (dt / Math.max(w.dur, 1)) * (1 - 0.5 * w.yield);
						const u = Math.min(w.u, 1);
						[x, y] = bez(w.P, u);
						[d1, d2] = bezD(w.P, u);
					}
					const [ang, bend] = pose(d1, d2);
					// the text turns gently with its path, never snaps to a new angle
					const ka = Math.min(1, dt * 1.5);
					w.ang += (ang - w.ang) * ka;
					w.bend += (bend - w.bend) * ka;
					// a word never leaves its path: near a forming material it fades away
					// instead, so the only word there is its own name
					const half = wordLen(w.cid) / 2;
					let near = 0;
					for (const [mx, my] of clear.values()) {
						const ax = S * 0.5 + half * 0.7 + 0.35;
						const ay = S * 0.5 + 0.4;
						const q = Math.hypot((x - mx) / ax, (y - my) / ay);
						near = Math.max(near, 1 - clamp((q - 0.75) / 0.4, 0, 1));
					}
					w.near += (near - w.near) * Math.min(1, dt * 1.2);
					w.x = x;
					w.y = y;
					const target = w.on && w.u < 1 ? (1 - 0.88 * w.yield) * (1 - 0.92 * w.near) : 0;
					w.alpha += (target - w.alpha) * Math.min(1, dt * (target > w.alpha ? 0.8 : 1.5));
					if (w.u >= 1 || (!w.on && w.alpha < 0.01)) words[k] = null;
					return;
				}
				w.t += dt;
				const [sx, sy] = w.spot;
				const fx = 0.03 * Math.sin(now * 0.4 + k); // a slow, barely visible float
				const fy = 0.02 * Math.sin(now * 0.31 + k * 2);
				w.ang = 0;
				w.bend = 0;
				if (w.phase === 'in') {
					// appears in place: transparency from low to high, rising a few cm
					const u = Math.min(w.t / OWN_IN, 1);
					const e = u * u * (3 - 2 * u);
					w.x = sx + fx;
					w.y = sy + fy - 0.06 * (1 - e);
					w.alpha = e;
					if (u >= 1) Object.assign(w, { phase: 'hold', t: 0 });
				} else if (w.phase === 'hold') {
					w.x = sx + fx;
					w.y = sy + fy;
					w.alpha = 1;
				} else { // out: fades away in place, from where it is now
					const u = Math.min(w.t / OWN_OUT, 1);
					w.alpha = Math.min(w.alpha, 1 - u * u * (3 - 2 * u));
					if (u >= 1) words[k] = null;
				}
			});

			const on = cc.on ? 1 : 0;
			return words.map((w) => (!w || w.delay > 0
				? { x: 0, y: 0, ang: 0, bend: 0, alpha: 0, concept: 0, len: 0, own: 0 }
				: { x: w.x, y: w.y, ang: w.ang, bend: w.bend, alpha: w.alpha * on, concept: w.cid,
					len: wordLen(w.cid), own: w.kind === 'own' ? 1 : 0 }));
		},

		// Concept id of a drifting word touched at (x, y), or -1; the word fades.
		hitConcept(x, y, reach = 0.35) {
			let best = reach;
			let bestK = -1;
			words.forEach((w, k) => {
				if (!w || w.kind !== 'drift' || w.alpha < 0.3 || w.delay > 0) return;
				const half = wordLen(w.cid) / 2;
				const c = Math.cos(w.ang);
				const s = Math.sin(w.ang);
				const dx = x - w.x;
				const dy = y - w.y;
				const lx = c * dx + s * dy;
				const ly = -s * dx + c * dy - w.bend * lx * lx;
				const d = Math.hypot(Math.max(Math.abs(lx) - half, 0), ly);
				if (d < best) {
					best = d;
					bestK = k;
				}
			});
			if (bestK < 0) return -1;
			words[bestK].on = false;
			return words[bestK].cid;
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
