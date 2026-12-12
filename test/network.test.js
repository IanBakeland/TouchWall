// Checks for the per-frame hand logic of Particle_Web_Final (src/wall/materials.js,
// links.js, words.js, network.js): which material a hand shows, the bridges between people
// and the floating innovation words. Plain logic, runs in Node (npm test).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { parseConcepts, parseLibrary } from '../src/shared/library.js';
import { parseCsv } from '../src/shared/csv.js';
import { field, connect, concepts as conceptCfg, reveal as revealCfg } from '../src/shared/config.js';
import { createMaterials, formsAt, hashU, matchPid, nearestPid } from '../src/wall/materials.js';
import { createLinks, MAX_LINKS } from '../src/wall/links.js';
import { createWords, MAX_AMBIENT, MAX_WORDS } from '../src/wall/words.js';
import { createNetwork } from '../src/wall/network.js';
import { stretchContrast } from '../src/wall/photos.js';

const read = (f) => readFileSync(new URL(`../public/photos/${f}`, import.meta.url), 'utf8');
const library = parseLibrary(read('photos.csv'), read('groups.csv'));
const concepts = parseConcepts(read('concepts.csv'));
const [colourHeader, ...colourRows] = parseCsv(read('colors.csv'));
const colours = colourRows.map((r) => Object.fromEntries(colourHeader.map((h, i) => [h, Number(r[i])])));
const wall = { x: 6, y: 2.5 };
const ctx = { field, wall, time: 100, library };
const S = Math.min(revealCfg.size, Math.min(wall.x, wall.y) * 0.95);
const matCfg = { releaseTime: 4, size: S };

test('hashU matches the WGSL / GLSL integer hash', () => {
	// reference value from _hashU() in script_reveal (Python, TouchDesigner)
	assert.equal(hashU(0), 0);
	assert.equal(hashU(1), 1753845952);
	assert.equal(hashU(0xffffffff), hashU(-1));
});

test('concepts.csv and colors.csv: one row per photo, short wall names', () => {
	assert.equal(concepts.length, library.photos.length);
	concepts.forEach((c, i) => assert.equal(c.id, i));
	assert.equal(colours.length, library.photos.length);
	assert.ok(concepts.every((c) => c.name.length <= 40), 'the short names from innovation_names.csv');
	assert.ok(concepts[0].groups.has('Ceilings'));
	assert.ok(concepts[0].keys.includes('CEILING'));
});

test('nearestPid gives a valid photo and skips materials another hand shows', () => {
	const pid = nearestPid(0, 0, new Set(), ctx);
	assert.ok(pid >= 0 && pid < library.photos.length);
	const other = nearestPid(0, 0, new Set([pid]), ctx);
	assert.notEqual(other, pid);
	// every photo taken: still a valid id
	const all = new Set(library.photos.map((p) => p.id));
	assert.ok(nearestPid(0, 0, all, ctx) >= 0);
});

test('a hand locks its material; lifted, it fades and flows back after Release Time', () => {
	const update = createMaterials(revealCfg.hands);
	let n = 0;
	const choose = () => n++;
	const hand = (s, x = 1) => [{ key: 'a', x, y: 0, s, pid: -1 }];
	let out = update(hand(0.1), 0, 0.1, matCfg, choose);
	assert.equal(out.length, revealCfg.hands);
	assert.equal(out[0].pid, 0);
	out = update(hand(0.5, 1.1), 1, 0.1, matCfg, choose);
	assert.equal(out[0].pid, 0, 'the same material while the hand stays');
	assert.deepEqual([out[0].x, out[0].age, out[0].rel], [1, 1, 0], 'anchored where it formed');
	out = update(hand(0.2), 2, 0.1, matCfg, choose); // fading: the hand lifted
	assert.equal(out[0].pid, 0);
	assert.ok(out[0].rel === 0 && out[0].s < 0.5, 'it lets go');
	out = update([], 5, 0.1, matCfg, choose);
	assert.equal(out[0].rel, 3, 'seconds since the hand left');
	out = update([], 6.5, 4, matCfg, choose);
	assert.equal(out[0].pid, -1, 'flowed back: the slot is free again');
});

test('a hand that moves on leaves its material behind and forms a new one at the new spot', () => {
	const update = createMaterials(revealCfg.hands);
	let n = 10;
	const choose = () => n++;
	const at = (x) => [{ key: 'a', x, y: 0, s: 1, pid: -1 }];
	update([{ key: 'a', x: -2, y: 0, s: 0.5, pid: -1 }], 0, 0.1, matCfg, choose);
	let out = update(at(-2), 0.1, 0.1, matCfg, choose);
	out = update(at(-2 + S * 0.4), 0.2, 0.1, matCfg, choose);
	assert.deepEqual(out.filter((o) => o.pid >= 0).map((o) => o.pid), [10], 'a small move: the same one');
	out = update(at(1), 0.3, 0.1, matCfg, choose);
	const live = out.filter((o) => o.pid >= 0);
	assert.deepEqual(live.map((o) => o.pid), [10, 11]);
	assert.equal(live[0].x, -2, 'the old one stays where it was');
	assert.equal(live[1].x, 1);
	out = update(at(1), 0.6, 0.1, matCfg, choose);
	assert.ok(out.find((o) => o.pid === 10).s < 1, 'and lets go');
});

test('a phone product is a hand with that exact photo, the touch gets the chosen one', () => {
	const update = createMaterials(revealCfg.hands);
	const choose = (x, y, inUse, h) => (h.pid >= 0 ? h.pid : 99);
	const touch = { key: 't0', x: 1, y: 0, s: 1, pid: -1 };
	const phone = (product) => ({ key: `p2:${product}`, x: -2, y: 0.3, s: 1, pid: product });
	let out = update([touch, phone(57)], 0, 0.1, matCfg, choose);
	assert.deepEqual(out.filter((o) => o.pid >= 0).map((o) => o.pid).sort(), [57, 99]);
	// the phone picks another product: a new hand key, the old product is let go
	out = update([touch, phone(80)], 0.1, 0.1, matCfg, choose);
	const p80 = out.find((o) => o.pid === 80);
	assert.deepEqual([p80.x, p80.y], [-2, 0.3], 'at the zone');
	assert.ok(out.find((o) => o.pid === 57).s < 1, 'the old product fades');
});

test('matchPid picks a product whose own colour matches the web under the hand', () => {
	// thumbnails: every photo shows a warm orange product
	const size = 4;
	const n = library.photos.length;
	const photos = new Uint8Array(n * size * size * 4);
	for (let j = 0; j < photos.length; j += 4) photos.set([240, 120, 30, 255], j);
	const look = { photos, cuts: photos, size };
	const fake = [{ id: 3, r: 0.1, g: 0.2, b: 0.9, sat: 0.8, lum: 0.25 }, { id: 4, r: 0.9, g: 0.45, b: 0.1, sat: 0.8, lum: 0.53 },
		{ id: 5, r: 0.5, g: 0.5, b: 0.5, sat: 0, lum: 0.5 }];
	const pick = matchPid(0, 0, new Set(), { ...ctx, look, colours: fake, random: () => 0 });
	assert.equal(pick, 4, 'the orange product');
	assert.notEqual(matchPid(0, 0, new Set([4]), { ...ctx, look, colours: fake, random: () => 0 }), 4, 'unless it is taken');
	assert.equal(matchPid(0, 0, new Set(), { ...ctx, colours }), nearestPid(0, 0, new Set(), ctx), 'no thumbnails: nearest form');
});


test('two holding hands closer than Connect Distance grow a link, which fades when one leaves', () => {
	const update = createLinks();
	let links;
	for (let i = 0; i < 60; i++) links = update(1 / 30, [held(2, 7), held(-1, 3)], connect);
	const live = links.filter((L) => L.str > 0);
	assert.equal(live.length, 1);
	assert.deepEqual(live[0].pos, [-1, 0, 2, 0], 'left hand first');
	assert.ok(Math.abs(live[0].str - 2 / connect.grow) < 1e-9);
	for (let i = 0; i < 30 * connect.fade + 2; i++) links = update(1 / 30, [held(2, 7), { ...held(-1, 3), rel: 1 }], connect);
	assert.ok(links.every((L) => L.str === 0));
	assert.equal(links.length, MAX_LINKS);
});

test('far-apart hands and Connect off make no link', () => {
	const update = createLinks();
	assert.ok(update(1, [held(-3, 1), held(5, 2)], connect).every((L) => L.str === 0));
	assert.ok(update(1, [held(0, 1), held(1, 2)], { ...connect, on: false }).every((L) => L.str === 0));
});

// a repeatable random generator for the words
const seeded = (s = 1) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const cfg = { field, concepts: conceptCfg, reveal: revealCfg };
const runWords = (words, from, to, hands, fps = 30) => {
	let out;
	for (let i = Math.round(from * fps); i < Math.round(to * fps); i++) {
		out = words.update({ dt: 1 / fps, now: i / fps, time: 100 + i / fps, hands, wall, cfg });
	}
	return out;
};
const held = (x, pid) => ({ x, y: 0, s: 1, pid, age: 5, rel: 0 });

test('a held material fades in its own name just above it, then related words enter', () => {
	const words = createWords({ concepts, photos: library.photos, groups: library.groups, random: seeded() });
	let out = runWords(words, 0, 1, [held(0, 5)]);
	assert.equal(out.length, MAX_WORDS);
	assert.ok(!out.some((w) => w.own && w.alpha > 0), 'not before the material starts to form');
	out = runWords(words, 1, 4, [held(0, 5)]);
	const own = out.find((w) => w.own);
	assert.equal(own.concept, 5);
	assert.equal(own.alpha, 1);
	assert.ok(own.y > 0 && own.y < wall.y / 2, 'above the material, on the wall');
	assert.ok(Math.abs(own.len - (conceptCfg.textHeight * 0.28 * concepts[5].name.length + conceptCfg.textHeight * 0.2)) < 1e-9);
	out = runWords(words, 4, 12, [held(0, 5)]);
	const related = out.filter((w) => !w.own && w.alpha > 0);
	assert.ok(related.length >= 1, 'a related word entered from an edge');
	const group = library.photos[5].group;
	assert.ok(related.every((w) => w.concept !== 5 && (concepts[w.concept].groups.has(group) || concepts[w.concept].keys.length)));
	// the hand leaves: the own name fades out in place
	out = runWords(words, 12, 15, []);
	assert.ok(!out.some((w) => w.own && w.alpha > 0));
});

test('touching a drifting word forms that innovation; if it is shown, a close relative', () => {
	const words = createWords({ concepts, photos: library.photos, groups: library.groups, random: seeded(3) });
	const out = runWords(words, 0, 14, [held(0, 5)]);
	const w = out.find((v) => !v.own && v.alpha >= 0.3);
	assert.ok(w, 'a visible drifting word');
	// a point on its text, along its angle
	const tx = w.x + Math.cos(w.ang) * w.len * 0.3;
	const ty = w.y + Math.sin(w.ang) * w.len * 0.3 + w.bend * (w.len * 0.3) ** 2;
	assert.equal(words.hitConcept(tx, ty), w.concept);
	runWords(words, 14, 16, [held(0, 5)]);
	assert.notEqual(words.hitConcept(tx, ty), w.concept, 'touched: it fades away');
	assert.equal(words.bestMaterial(w.concept, new Set()), w.concept);
	assert.notEqual(words.bestMaterial(w.concept, new Set([w.concept])), w.concept);
	const own = out.find((v) => v.own);
	assert.equal(words.hitConcept(own.x, own.y), -1, 'a material\'s own name is not a button');
	assert.equal(words.hitConcept(10, 10), -1, 'nothing there');
});

test('with nobody at the wall a few names glide through the web, timed to its clouds', () => {
	const words = createWords({ concepts, photos: library.photos, groups: library.groups, random: seeded(7) });
	let most = 0;
	let seen = false;
	for (let t = 0; t < 120; t += 1) {
		const out = runWords(words, t, t + 1, []);
		const on = out.filter((w) => w.alpha > 0.01);
		most = Math.max(most, on.length);
		if (on.some((w) => w.alpha > 0.5 && Math.abs(w.x) < wall.x / 2)) seen = true;
		assert.ok(on.every((w) => !w.own));
	}
	assert.ok(seen, 'a word drifted onto the wall');
	assert.ok(most >= 1 && most <= MAX_AMBIENT, `at most ${MAX_AMBIENT} at once, got ${most}`);
	const off = createWords({ concepts, photos: library.photos, groups: library.groups, random: seeded(7) });
	const silent = (() => {
		let out;
		for (let i = 0; i < 30 * 60; i++) {
			out = off.update({ dt: 1 / 30, now: i / 30, time: 0, hands: [], wall, cfg: { ...cfg, field: { ...field, flowSpeed: 0 } } });
		}
		return out;
	})();
	assert.ok(silent.every((w) => w.alpha === 0), 'a frozen web has no clouds to follow');
});

test('one tap is enough: the material stays tapHold seconds after the hand left', () => {
	const network = createNetwork({ library: { ...library, concepts }, colours });
	const netCfg = { field, reveal: { ...revealCfg, tapHold: 7 }, connect, concepts: conceptCfg };
	const slot = (s) => ({ x: 1, y: 0.2, s, vx: 0, vy: 0 });
	const empty = Array.from({ length: 8 }, () => slot(0));
	const step = (now, s) => {
		network.update({ dt: 0.1, now, time: 100, slots: [slot(s), ...empty.slice(1)], phones: [], wall, cfg: netCfg });
		const d = network.texture.image.data; // row 0, column 0 = (x, y, strength, photo id)
		return { s: d[2], pid: d[3] };
	};
	assert.ok(step(0, 0.1).pid >= 0, 'a material from the first touch frame');
	step(0.2, 0.15);                       // a short tap: the hand is gone again
	let h = step(0.3, 0.05);               // fading out
	assert.equal(h.s, 1, 'the material stays');
	h = step(7.1, 0);
	assert.ok(h.pid >= 0 && h.s === 1, 'still there just before the 7 s are up');
	for (let t = 7.4; t < 8.5; t += 0.1) h = step(t, 0);
	assert.equal(h.s, 0, 'then it lets go and flows back');
});

test('a touch too close to another material forms none, until that one has its last seconds', () => {
	const network = createNetwork({ library: { ...library, concepts }, colours });
	const netCfg = { field, reveal: { ...revealCfg, tapHold: 7, gap: 1, takeOver: 2 }, connect,
		concepts: { ...conceptCfg, on: false } };
	const touch = (x, s) => ({ x, y: 0, s, vx: 0, vy: 0 });
	const off = touch(0, 0);
	const shown = () => {
		const d = network.texture.image.data; // row 0: (x, y, strength, photo id) per material slot
		return Array.from({ length: revealCfg.hands }, (_, k) => ({ x: d[k * 4], pid: d[k * 4 + 3] }))
			.filter((m) => m.pid >= 0).map((m) => m.x).sort((a, b) => a - b);
	};
	const step = (now, slots) => network.update({ dt: 0.1, now, time: 100,
		slots: [...slots, ...Array(8 - slots.length).fill(off)], phones: [], wall, cfg: netCfg });
	step(0, [touch(1, 1)]);                         // A taps at x = 1 and lifts: it stays until 7.1 s
	step(0.1, [touch(1, 0.5)]);
	step(0.2, [off, touch(1.5, 1)]);                // B lands 0.5 m from it and stays
	assert.deepEqual(shown(), [1], 'B too close: only A');
	step(0.3, [off, touch(1.5, 1), touch(-2, 1)]);  // C far away
	assert.deepEqual(shown(), [-2, 1], 'C far enough: its own material');
	for (let t = 0.4; t < 5; t += 0.1) step(t, [off, touch(1.5, 1), touch(-2, 1)]);
	assert.deepEqual(shown(), [-2, 1], 'B still waits while A has more than 2 s');
	for (let t = 5; t < 5.3; t += 0.1) step(t, [off, touch(1.5, 1), touch(-2, 1)]);
	assert.deepEqual(shown(), [-2, 1, 1.5], 'in A\'s last 2 s B gets its own');
});

test('the call to touch moves a material aside, with the web, and back when it closes', () => {
	const network = createNetwork({ library: { ...library, concepts }, colours });
	const netCfg = { field, reveal: { ...revealCfg, tapHold: 30 }, connect, concepts: { ...conceptCfg, on: false } };
	const off = { x: 0, y: 0, s: 0, vx: 0, vy: 0 };
	const step = (now, s, invite = null) => {
		network.update({ dt: 0.1, now, time: 100, slots: [{ x: 0.3, y: 0, s, vx: 0, vy: 0 }, ...Array(7).fill(off)],
			phones: [], wall, invite, cfg: netCfg });
		return network.texture.image.data[0]; // row 0, slot 0: the material's x
	};
	step(0, 1);
	step(0.1, 0.5); // a tap at x = 0.3 that stays
	const hole = { x: 0, y: 0, s: 1, r: 1, text: 1 };
	let x = step(0.2, 0, hole);
	assert.ok(x > 0.3 && x < 1, `it starts to move, not jump, got ${x}`);
	for (let t = 0.3; t < 4; t += 0.1) x = step(t, 0, hole);
	assert.ok(Math.abs(x - (wall.x / 2 - S / 2)) < 0.05, `to the right, as far as the wall goes, got ${x}`);
	for (let t = 4; t < 8; t += 0.1) x = step(t, 0);
	assert.ok(Math.abs(x - 0.3) < 0.01, `back where it formed, got ${x}`);
});

test('a swipe moves the particles but forms no new materials: only the first touch shows one', () => {
	const network = createNetwork({ library: { ...library, concepts }, colours });
	const netCfg = { field, reveal: revealCfg, connect, concepts: { ...conceptCfg, on: false } };
	const empty = Array.from({ length: 7 }, () => ({ x: 0, y: 0, s: 0, vx: 0, vy: 0 }));
	const shown = () => {
		const d = network.texture.image.data; // row 0: (x, y, strength, photo id) per material slot
		return Array.from({ length: revealCfg.hands }, (_, k) => ({ x: d[k * 4], pid: d[k * 4 + 3] })).filter((m) => m.pid >= 0);
	};
	// one finger lands at x = -2.5 and swipes 5 m to the right in 2 s without lifting
	for (let k = 0; k <= 20; k++) {
		const x = -2.5 + k * 0.25;
		const slots = [{ x, y: 0, s: Math.min(1, 0.2 + k * 0.2), vx: 2.5, vy: 0 }, ...empty];
		network.update({ dt: 0.1, now: k * 0.1, time: 100, slots, phones: [], wall, cfg: netCfg });
	}
	const mats = shown();
	assert.equal(mats.length, 1, 'one material, from the first touch');
	assert.ok(Math.abs(mats[0].x - -2.5) < 1e-6, 'where the finger first landed');
});

test('a phone product forms at its zone through the network', () => {
	const network = createNetwork({ library: { ...library, concepts }, colours });
	const netCfg = { field, reveal: revealCfg, connect, concepts: conceptCfg };
	const slots = Array.from({ length: 8 }, () => ({ x: 0, y: 0, s: 0, vx: 0, vy: 0 }));
	const phones = [{ slot: 2, x: -2, y: 0.3, s: 0.6, product: 42 }];
	network.update({ dt: 0.1, now: 0, time: 100, slots, phones, wall, cfg: netCfg });
	const d = network.texture.image.data;
	assert.deepEqual([d[0], d[1], d[3]], [-2, Math.fround(0.3), 42], 'at the zone (float texture)');
});

test('stretchContrast spreads a white product over the full range, keeps the background', () => {
	const px = new Uint8ClampedArray([200, 200, 200, 255, 240, 240, 240, 255, 255, 255, 255, 255]);
	// enough product pixels for the statistics: repeat the two product greys
	const many = new Uint8ClampedArray(4 * 400); // half 200 grey, half 240 grey
	for (let j = 0; j < many.length; j += 4) many.set(j < 800 ? [200, 200, 200, 255] : [240, 240, 240, 255], j);
	stretchContrast(many, 1);
	assert.ok(many[0] < 140, `the darker grey becomes clearly darker, got ${many[0]}`);
	assert.ok(many[800] > 225, `the light grey stays light, got ${many[800]}`);
	stretchContrast(px, 1); // too few product pixels: unchanged
	assert.deepEqual([...px.slice(0, 3)], [200, 200, 200]);
	const colour = new Uint8ClampedArray(4 * 400);
	for (let j = 0; j < colour.length; j += 4) colour.set(j < 800 ? [5, 10, 30, 255] : [250, 235, 200, 255], j);
	const before = [...colour.slice(0, 4), ...colour.slice(800, 804)];
	stretchContrast(colour, 1);
	[...colour.slice(0, 4), ...colour.slice(800, 804)].forEach((v, k) => assert.ok(Math.abs(v - before[k]) <= 25,
		`a photo that already uses the full range hardly changes (${before[k]} -> ${v})`));
});

test('while a form crossfades to its next photo, both photos count by their share', () => {
	let mixed = null;
	for (let t = 0; t < 30 && !mixed; t += 0.25) {
		const fs = formsAt(0, 0, { ...ctx, time: t });
		if (fs.length > Math.floor(field.blobs)) mixed = fs;
	}
	assert.ok(mixed, 'some form is crossfading at some moment');
	assert.ok(mixed.every((f) => f.w > 0 && f.w <= 1));
	const total = mixed.reduce((sum, f) => sum + f.w, 0);
	const plain = formsAt(0, 0, { ...ctx, time: 0.001 });
	assert.ok(total <= Math.floor(field.blobs) && plain.every((f) => f.w <= 1), 'shares split a form, never add to it');
});

test('row 2 carries the wake of every touch: its velocity, its strength and 0.45 m (glsl_sim)', () => {
	const network = createNetwork({ library: { ...library, concepts }, colours });
	const netCfg = { field, reveal: revealCfg, connect, concepts: { ...conceptCfg, on: false } };
	const slots = Array.from({ length: 8 }, (_, k) => ({ x: k - 4, y: 0, s: k / 8, vx: k * 0.1, vy: -0.2, r: 0.45 }));
	network.update({ dt: 0.1, now: 1, time: 100, slots, phones: [], wall, cfg: netCfg });
	const d = network.texture.image.data;
	for (let k = 0; k < 8; k++) {
		const i = (2 * 8 + k) * 4; // row 2, column k
		assert.deepEqual([...d.slice(i, i + 4)], [Math.fround(k * 0.1), Math.fround(-0.2), k / 8, Math.fround(0.45)]);
	}
});
