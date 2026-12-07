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

// The material a hand gets at (x, y), skipping materials that another hand already shows
// (exclude). Several forms overlap everywhere: the nearest one may show only its dimmed
// studio background right there while the colour you actually see comes from another, so
// every form is scored by its weight at that point (as in particles.wgsl) times how bright
// the colour is that it shows there. And the spot may be an orange corner of a product that
// is white overall: so the material is the product whose own colour (the cut-out, on the
// thumbnails) is closest to the colour you see, preferring the photos at that spot.
// field = config.field, wall = visible wall {x, y} (m), time = flow time,
// library = { photos, groups }, look = { photos, cuts, size } thumbnails from photos.js
// (optional: without them the nearest form wins).
export function nearestPid(x, y, exclude, ctx) {
	const found = formsAt(x, y, ctx).sort((p, q) => q.score - p.score || p.pid - q.pid);
	if (ctx.look) {
		const seen = found[0].colour;
		const here = new Map();
		for (const f of found) here.set(f.pid, Math.max(here.get(f.pid) ?? 0, f.w));
		let best = -1;
		let bestCost = Infinity;
		productColours(ctx.look, ctx.library.photos.length).forEach((c, pid) => {
			if (exclude.has(pid)) return;
			const cost = colourDistance(c, seen) - HERE_BONUS * (here.get(pid) ?? 0);
			if (cost < bestCost) [best, bestCost] = [pid, cost];
		});
		if (best >= 0) return best;
	}
	// a material that no other hand shows right now: the most visible form first
	const free = found.find((f) => !exclude.has(f.pid));
	if (free) return free.pid;
	// all taken: a neighbour from the same group as the most visible form
	const pid = found[0].pid;
	const g = ctx.library.groups[ctx.library.photos[pid].groupId];
	const count = Math.max(g.count, 1);
	for (let s = 1; s < count; s++) {
		const cand = g.start + ((pid - g.start + s) % count);
		if (!exclude.has(cand)) return cand;
	}
	return pid;
}

const SIGMA = 0.42;      // particles.wgsl
const PHOTO_SPAN = 0.9;  // particles.wgsl

// Every photo the forms show at (x, y): { pid, w (its form's weight there, 0..1, times its
// share of the form while the form crossfades to its next photo), colour (0..1 rgb it shows
// there), score (w x brightness) }. Mirrors makeForm(), formPid(), the form weights and
// photoCol() of particles.wgsl.
export function formsAt(x, y, { field, wall, time: t, library, look }) {
	const seedU = Math.floor(field.seed * 7919) >>> 0;
	const n = Math.max(1, Math.min(8, Math.floor(field.blobs)));
	const nPhotos = Math.max(library.photos.length, 1);
	const cycle = Math.max(field.imageCycle, 1);
	const offs = hashU(seedU + 3) % nPhotos;
	const forms = [];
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
		// crossfade: this share of the form's particles already shows the next photo, in
		// regions that drift with a noise field (formPid()), so count both photos by share
		const next = smooth(0.55, 1, cyc - step);
		const d = (lx * lx + ly * ly) / (SIGMA * SIGMA);
		for (const [s, share] of [[step, 1 - next], [step + 1, next]]) {
			if (share > 0) forms.push({ pid: (k * 7 + offs + s * 3) % nPhotos, share, d, lx, ly });
		}
	}
	const dMin = Math.min(...forms.map((f) => f.d));
	return forms.map(({ pid, share, d, lx, ly }) => {
		const w = Math.exp(-0.5 * (d - dMin)) * share;
		const colour = look ? shownColour(look, pid, lx, ly, field.photoBackground ?? 1) : [1, 1, 1];
		return { pid, w, colour, score: w * Math.max(...colour) };
	});
}

const HERE_BONUS = 0.12; // how much closer in colour another product must be to beat one at the spot

// Hue and saturation (the colour scaled to its brightest channel) count fully, brightness a
// little: a dimmed orange is still orange.
function colourDistance(a, b) {
	const ma = Math.max(...a, 1e-3);
	const mb = Math.max(...b, 1e-3);
	const hue = Math.hypot(a[0] / ma - b[0] / mb, a[1] / ma - b[1] / mb, a[2] / ma - b[2] / mb);
	return hue + 0.3 * Math.abs(ma - mb);
}

// Average colour of every product: its photo under the cut-out (alpha-weighted), or the
// whole photo without its studio background when there is no cut-out. Computed once per
// look and kept on it.
function productColours(look, n) {
	if (look.colours) return look.colours;
	const px = look.size * look.size;
	look.colours = Array.from({ length: n }, (_, pid) => {
		const sum = [0, 0, 0, 0];
		const rest = [0, 0, 0, 0];
		for (let j = pid * px * 4; j < (pid + 1) * px * 4; j += 4) {
			const c = [look.photos[j] / 255, look.photos[j + 1] / 255, look.photos[j + 2] / 255];
			const a = look.cuts[j + 3] / 255;
			for (let k = 0; k < 3; k++) sum[k] += c[k] * a;
			sum[3] += a;
			if (!isBlank(c)) {
				for (let k = 0; k < 3; k++) rest[k] += c[k];
				rest[3]++;
			}
		}
		const [r, g, b, w] = sum[3] > px * 0.02 ? sum : rest[3] ? rest : [1, 1, 1, 1];
		return [r / w, g / w, b / w];
	});
	return look.colours;
}

// photoCol() of particles.wgsl on the thumbnails: the photo across the form (mirrored
// beyond its edge), white studio background looked past towards the centre and dimmed, the
// background next to the product dimmed to `bg` (cut-out alpha).
function shownColour(look, pid, lx, ly, bg) {
	const mirror = (u) => 1 - Math.abs(1 - (((u % 2) + 2) % 2));
	let u = mirror(0.5 + lx / (2 * PHOTO_SPAN));
	let v = mirror(0.5 + ly / (2 * PHOTO_SPAN));
	let c = texel(look, look.photos, pid, u, v);
	for (let k = 0; k < 2 && isBlank(c); k++) {
		u = 0.5 + (u - 0.5) * 0.5;
		v = 0.5 + (v - 0.5) * 0.5;
		c = texel(look, look.photos, pid, u, v);
	}
	const alpha = texel(look, look.cuts, pid, u, v)[3];
	const dim = (isBlank(c) ? 0.45 : 1) * (bg + (1 - bg) * alpha);
	return c.slice(0, 3).map((ch) => ch * dim);
}

// pixel of thumbnail `layer` at (u, v), v up (as photo() in particles.wgsl), 0..1 rgba
function texel({ size }, thumbs, layer, u, v) {
	const tx = Math.min(Math.floor(u * size), size - 1);
	const ty = Math.min(Math.floor((1 - v) * size), size - 1);
	const j = ((layer * size + ty) * size + tx) * 4;
	return [thumbs[j] / 255, thumbs[j + 1] / 255, thumbs[j + 2] / 255, thumbs[j + 3] / 255];
}

const isBlank = (c) => {
	const mx = Math.max(c[0], c[1], c[2]);
	return mx >= 0.86 && mx - Math.min(c[0], c[1], c[2]) <= 0.09;
};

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
