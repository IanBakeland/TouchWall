// Checks for the per-frame hand logic of the v28 particle system (src/wall/materials.js,
// links.js, words.js): which material a hand shows, the bridges between people and the
// floating innovation words. Plain logic, runs in Node (npm test).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { parseConcepts, parseLibrary } from '../src/shared/library.js';
import { field, connect, concepts as conceptCfg, reveal as revealCfg } from '../src/shared/config.js';
import { assignColumns, createMaterials, formsAt, hashU, nearestPid } from '../src/wall/materials.js';
import { createLinks, MAX_LINKS } from '../src/wall/links.js';
import { createWords, EM_PER_CHAR, MAX_WORDS, wordCurve } from '../src/wall/words.js';
import { createNetwork } from '../src/wall/network.js';
import { stretchContrast } from '../src/wall/photos.js';

const read = (f) => readFileSync(new URL(`../public/photos/${f}`, import.meta.url), 'utf8');
const library = parseLibrary(read('photos.csv'), read('groups.csv'));
const concepts = parseConcepts(read('concepts.csv'));
const wall = { x: 6, y: 2.5 };
const ctx = { field, wall, time: 100, library };
const hand = (x, y, s = 1) => ({ x, y, s });
const none = () => hand(0, 0, 0);

test('hashU matches the WGSL / GLSL integer hash', () => {
	// reference value from _hashU() in script_reveal (Python, TouchDesigner)
	assert.equal(hashU(0), 0);
	assert.equal(hashU(1), 1753845952);
	assert.equal(hashU(0xffffffff), hashU(-1));
});

test('concepts.csv: one innovation per photo, with groups and keywords', () => {
	assert.equal(concepts.length, library.photos.length);
	concepts.forEach((c, i) => assert.equal(c.id, i));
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

test('a hand locks its material until it has been gone for Release Time', () => {
	const update = createMaterials(2);
	let n = 0;
	const choose = () => n++;
	let out = update([hand(1, 0, 0.1), none()], 0, 4, choose);
	assert.equal(out[0].pid, 0);
	assert.equal(out[1].pid, -1);
	out = update([hand(1.2, 0, 0.5), none()], 1, 4, choose);
	assert.equal(out[0].pid, 0, 'the same material while the hand stays');
	assert.equal(out[0].age, 1);
	assert.equal(out[0].rel, 0);
	out = update([hand(1.2, 0, 0.2), none()], 2, 4, choose); // fading: the hand left
	assert.equal(out[0].pid, 0);
	out = update([hand(1.2, 0, 0), none()], 5, 4, choose);
	assert.equal(out[0].rel, 3, 'seconds since the hand left');
	out = update([hand(1.2, 0, 0), none()], 6.5, 4, choose);
	assert.equal(out[0].pid, -1, 'flowed back: the slot is free again');
});

test('a phone product is a hand with that exact photo; columns stay reserved until it flowed back', () => {
	const update = createMaterials(2);
	const cols = [null, null];
	const choose = (x, y, inUse, slot) => (slot.pid >= 0 ? slot.pid : 99);
	const touch = { key: 't0', x: 1, y: 0, s: 1, pid: -1 };
	const phone = (product) => ({ key: `p2:${product}`, x: -2, y: 0.3, s: 1, pid: product });
	let out = update(assignColumns(cols, [touch, phone(57)], []), 0, 4, choose);
	assert.deepEqual(out.map((h) => h.pid), [99, 57], 'the touch its nearest material, the phone its product');
	// a third source while both columns are busy gets nothing
	out = update(assignColumns(cols, [touch, phone(57), { key: 't1', x: 0, y: 0, s: 1, pid: -1 }], out), 1, 4, choose);
	assert.deepEqual(out.map((h) => h.pid), [99, 57]);
	// the phone switches product: 57 flows back first, so 80 has no column yet
	out = update(assignColumns(cols, [touch, phone(80)], out), 2, 4, choose);
	assert.deepEqual(out.map((h) => h.pid), [99, 57]);
	assert.equal(out[1].s, 0, 'the old product is let go');
	out = update(assignColumns(cols, [touch, phone(80)], out), 6.5, 4, choose); // released
	out = update(assignColumns(cols, [touch, phone(80)], out), 6.6, 4, choose);
	assert.deepEqual(out.map((h) => h.pid), [99, 80], 'then the new product forms in the freed column');
	assert.deepEqual([out[1].x, out[1].y], [-2, 0.3], 'at the zone');
});

const held = (x, pid) => ({ x, y: 0, s: 1, pid, age: 5, rel: 0 });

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

// a repeatable random generator for the word placement
const seeded = (s = 1) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const cfg = { concepts: conceptCfg, reveal: revealCfg };

test('a held material brings up its own name and its related innovations (Related Words)', () => {
	const words = createWords({ concepts, photos: library.photos, random: seeded() });
	let out;
	for (let i = 0; i < 300; i++) out = words.update(1 / 30, i / 30, [held(0, 5)], wall, cfg);
	const on = out.filter((w) => w.str > 0);
	assert.equal(out.length, MAX_WORDS);
	const own = on.find((w) => w.concept === 5);
	assert.ok(own, 'the own name');
	assert.equal(own.l2, -2);
	const related = on.filter((w) => w.concept !== 5);
	assert.equal(related.length, conceptCfg.related);
	assert.equal(conceptCfg.related, 1, 'calm: one related word per material');
	// related = same group or shared title words, never the material itself
	const group = library.photos[5].group;
	assert.ok(related.every((w) => concepts[w.concept].groups.has(group) || concepts[w.concept].keys.length));
});

test('touching a visible word forms that innovation; if it is shown, a close relative', () => {
	const words = createWords({ concepts, photos: library.photos, random: seeded(3) });
	let out;
	// 25 s: the words have glided a good way along their curves
	for (let i = 0; i < 30 * 25; i++) out = words.update(1 / 30, i / 30, [held(0, 5)], wall, cfg);
	const w = out.find((v) => v.str > 0.5 && v.l2 !== -2);
	// where the text is on its gliding curve right now: its last letter
	const curve = wordCurve(out.indexOf(w), w, conceptCfg.textHeight * EM_PER_CHAR * concepts[w.concept].name.length);
	const [tx, ty] = curve.point(curve.start + curve.span * 0.95);
	assert.ok(Math.hypot(tx - w.x, ty - w.y) > 0.3, 'the text has moved away from its anchor');
	const cid = words.hitConcept(tx, ty + 0.05, conceptCfg.textHeight);
	assert.equal(cid, w.concept);
	assert.equal(words.bestMaterial(cid, new Set()), cid);
	const alt = words.bestMaterial(cid, new Set([cid]));
	assert.notEqual(alt, cid);
	assert.equal(words.hitConcept(10, 10, conceptCfg.textHeight), -1, 'nothing there');
});

test('with nobody at the wall an ambient word comes and goes', () => {
	const words = createWords({ concepts, photos: library.photos, random: seeded(7) });
	let seen = false;
	let out;
	for (let i = 0; i < 30 * 60; i++) {
		out = words.update(1 / 30, i / 30, [], wall, cfg);
		if (out.some((w) => w.str > 0.5 && w.l1 === -1)) seen = true;
	}
	assert.ok(seen);
	assert.ok(out.filter((w) => w.str > 0).length <= 1, 'one at a time');
});

test('one tap is enough: the material stays tapHold seconds after the hand left', () => {
	const network = createNetwork({ library: { ...library, concepts } });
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
	h = step(7.4, 0);
	assert.equal(h.s, 0, 'then it lets go and flows back');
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

test('a touch gets the material whose colour is visible there, not just the nearest form', () => {
	// a spot where two forms overlap about equally
	let at = null;
	for (let x = -3; x <= 3 && !at; x += 0.05) {
		const ws = formsAt(x, 0, ctx).sort((p, q) => q.w - p.w);
		if (ws[1].w > 0.5 && ws[0].pid !== ws[1].pid) at = { x, near: ws[0].pid, other: ws[1].pid };
	}
	assert.ok(at, 'two overlapping forms somewhere on the wall');
	// thumbnails: the nearest form's photo is white studio background only, the other orange
	const size = 4;
	const n = library.photos.length;
	const photos = new Uint8Array(n * size * size * 4).fill(250);
	const cuts = new Uint8Array(n * size * size * 4); // no product anywhere ...
	const layer = (pid) => [pid * size * size * 4, (pid + 1) * size * size * 4];
	for (let j = layer(at.other)[0]; j < layer(at.other)[1]; j += 4) {
		photos.set([240, 120, 30, 255], j);
		cuts.set([240, 120, 30, 255], j); // ... except the orange product
	}
	// one more orange product, somewhere else in the library
	const elsewhere = [...Array(n).keys()].find((pid) => pid !== at.near && pid !== at.other
		&& formsAt(at.x, 0, ctx).every((f) => f.pid !== pid));
	for (let j = layer(elsewhere)[0]; j < layer(elsewhere)[1]; j += 4) {
		photos.set([230, 110, 20, 255], j);
		cuts.set([230, 110, 20, 255], j);
	}
	const look = { photos, cuts, size };
	assert.equal(nearestPid(at.x, 0, new Set(), ctx), at.near, 'by distance alone: the white one');
	assert.equal(nearestPid(at.x, 0, new Set(), { ...ctx, look }), at.other, 'what you see: the orange one');
	assert.equal(nearestPid(at.x, 0, new Set([at.other]), { ...ctx, look }), elsewhere,
		'that one is taken: another orange product, not a white one');
});

test('a word writes in, and when its material goes it slides away as far as it was written', () => {
	const words = createWords({ concepts, photos: library.photos, random: seeded(5) });
	let out;
	for (let i = 0; i < 30 * 10; i++) out = words.update(1 / 30, i / 30, [held(0, 5)], wall, cfg);
	const own = out.findIndex((w) => w.own);
	assert.equal(out[own].write, 1, 'fully written');
	assert.equal(out[own].leave, 0, 'in place');
	const steps = [];
	for (let i = 0; i < 30 * conceptCfg.fadeOut + 5; i++) {
		out = words.update(1 / 30, 10 + i / 30, [], wall, cfg);
		steps.push(out[own]);
	}
	assert.ok(steps.every((w) => w.write === 1), 'it stays written while it leaves');
	assert.ok(steps.every((w, k) => k === 0 || w.leave >= steps[k - 1].leave), 'it only moves away');
	assert.equal(out[own].str, 0, 'gone');
	assert.equal(words.hitConcept(steps[5].x, steps[5].y, conceptCfg.textHeight), -1, 'a leaving word cannot be touched');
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
