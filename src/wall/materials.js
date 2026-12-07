// Which material appears at each hand (Material Reveal).
// Port of /project1/particle_field/script_reveal (Particle_Web_v28).
//
// The moment a hand arrives, the material of the particle form nearest to that hand is
// locked (same forms and photo cycle as makeForm() in shaders/particles.wgsl). It stays
// for as long as that hand stays, so the image does not switch while you look at it. When
// the hand leaves, the material keeps its photo for Release Time, so its particles can flow
// back into the web instead of vanishing with the touch.
//
// Touching a floating innovation word forms that innovation instead (words.js), and a
// product picked on a phone forms exactly that product at its zone (assignColumns()).
//
// Plain logic without three.js, so it runs (and is tested) in Node too.

export const hashU = (v) => {
	let x = v >>> 0;
	x ^= x >>> 16;
	x = Math.imul(x, 0x7feb352d) >>> 0;
	x ^= x >>> 15;
	x = Math.imul(x, 0x846ca68b) >>> 0;
	x ^= x >>> 16;
	return x >>> 0;
};

// rnd(i, salt, seed) of particles.wgsl
const rnd = (i, salt, seedU) =>
	hashU((Math.imul(i, 0x9e3779b9) ^ hashU(salt + Math.imul(seedU, 0x85ebca6b))) >>> 0) / 4294967295;

const smooth = (a, b, x) => {
	const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
	return t * t * (3 - 2 * t);
};

const TAU = 6.28318530718;

// Photo shown by the particle form nearest to (x, y), skipping materials that another hand
// already shows (exclude). field = config.field, wall = visible wall {x, y} (m),
// time = flow time, library = { photos, groups }.
export function nearestPid(x, y, exclude, { field, wall, time: t, library }) {
	const seedU = Math.floor(field.seed * 7919) >>> 0;
	const n = Math.max(1, Math.min(8, Math.floor(field.blobs)));
	const nPhotos = Math.max(library.photos.length, 1);
	const cycle = Math.max(field.imageCycle, 1);
	const offs = hashU(seedU + 3) % nPhotos;
	const found = [];
	for (let k = 0; k < n; k++) {
		// must match makeForm() in particles.wgsl
		const slot = (k + 0.5) / n - 0.5;
		const jx = (rnd(k, 12, seedU) - 0.5) * 0.5 / n;
		const bx = (slot + jx) * wall.x;
		const by = (rnd(k, 13, seedU) - 0.5) * wall.y * 0.7;
		const fx = 0.07 + 0.08 * rnd(k, 20, seedU);
		const fy = 0.07 + 0.08 * rnd(k, 21, seedU);
		const phx = rnd(k, 22, seedU) * TAU;
		const phy = rnd(k, 23, seedU) * TAU;
		const cx = bx + field.drift * Math.sin(t * fx + phx);
		const cy = by + field.drift * 0.6 * Math.sin(t * fy + phy);
		const r = field.blobSizeMin + (field.blobSizeMax - field.blobSizeMin) * rnd(k, 11, seedU);
		const a = rnd(k, 14, seedU) * TAU + t * (rnd(k, 24, seedU) - 0.5) * 0.08;
		const breathe = 1 + 0.08 * Math.sin(t * 0.21 + phx * 1.7);
		const stx = (1 + 0.6 * rnd(k, 15, seedU)) * breathe;
		const sty = (0.65 + 0.35 * rnd(k, 16, seedU)) * breathe;
		const vx = x - cx;
		const vy = y - cy;
		const lx = (Math.cos(a) * vx + Math.sin(a) * vy) / (stx * r);
		const ly = (-Math.sin(a) * vx + Math.cos(a) * vy) / (sty * r);
		const cyc = t / cycle + rnd(k, 25, seedU);
		const step = Math.floor(cyc);
		const next = smooth(0.55, 1, cyc - step) > 0.5 ? 1 : 0;
		found.push({ d: lx * lx + ly * ly, pid: (k * 7 + offs + (step + next) * 3) % nPhotos });
	}
	found.sort((p, q) => p.d - q.d || p.pid - q.pid);
	// a material that no other hand shows right now: nearest form first
	const free = found.find((f) => !exclude.has(f.pid));
	if (free) return free.pid;
	// all taken: a neighbour from the same group as the nearest form
	const pid = found[0].pid;
	const g = library.groups[library.photos[pid].groupId];
	const count = Math.max(g.count, 1);
	for (let s = 1; s < count; s++) {
		const cand = g.start + ((pid - g.start + s) % count);
		if (!exclude.has(cand)) return cand;
	}
	return pid;
}

// The material reveal has a few hand columns (MAX_HANDS in shaders/reveal.wgsl). Every
// source that wants a material (a touch slot, a phone's product) gets one and keeps it while
// it is there; after it left, the column stays reserved until its material has flowed back
// (prev[k].pid < 0), so the particles of one material never jump to another.
// cols = per column the last source or null (changed in place), sources = this frame's
// [{ key, x, y, s, pid (forced photo id or -1) }], prev = last frame's update() result.
// Returns the input for update(): per column { x, y, s, pid }.
export function assignColumns(cols, sources, prev) {
	const here = new Set(sources.map((src) => src.key));
	cols.forEach((c, k) => {
		if (c && !here.has(c.key) && !(prev[k]?.pid >= 0)) cols[k] = null;
	});
	for (const src of sources) {
		let k = cols.findIndex((c) => c?.key === src.key);
		if (k < 0) k = cols.indexOf(null);
		if (k >= 0) cols[k] = src; // all columns busy: no material, like a 5th hand in TD
	}
	return cols.map((c) => (c
		? { ...c, s: here.has(c.key) ? c.s : 0 }
		: { x: 0, y: 0, s: 0, pid: -1 }));
}

// slotCount = hand columns. Returns update(), which gives per slot
// { x, y, s, pid (-1 = none), age (s since chosen), rel (s since the hand left, 0 = stays) }.
export function createMaterials(slotCount) {
	const state = Array.from({ length: slotCount }, () => ({ pid: -1, since: 0, relStart: -1, prevS: 0 }));

	// slots = touch slots {x, y, s}, now = wall clock (s), releaseTime = Revealrelease (s),
	// choose(x, y, inUse, slot) = the photo id a new hand at (x, y) shows
	return function update(slots, now, releaseTime, choose) {
		const relTime = Math.max(releaseTime, 0.1);
		return slots.map(({ x, y, s }, i) => {
			const st = state[i];
			if (st.pid < 0) {
				if (s > 0 && s >= st.prevS) {
					const inUse = new Set(state.filter((o) => o.pid >= 0).map((o) => o.pid));
					st.pid = choose(x, y, inUse, slots[i]);
					st.since = now;
					st.relStart = -1;
				}
			} else {
				if (s > st.prevS + 1e-4) st.relStart = -1;                          // hand (back) on the wall
				else if (s < st.prevS - 1e-6 && st.relStart < 0) st.relStart = now; // hand left: flow out
				if (st.relStart >= 0 && s <= 0 && now - st.relStart > relTime) {
					st.pid = -1;                                                    // fully flowed back: slot free
					st.relStart = -1;
				}
			}
			st.prevS = s;
			return {
				x, y, s,
				pid: st.pid,
				age: st.pid >= 0 ? now - st.since : 0,
				rel: st.pid >= 0 && st.relStart >= 0 ? now - st.relStart : 0,
			};
		});
	};
}
