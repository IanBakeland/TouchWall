// The hallway screen's logic without a GPU or a Kinect: people.js (wind / gather, the ambient
// visitor), network.js (people as hand data) and sound.js's note parser (the rest needs Web Audio,
// so it is tried in the browser).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { AMBIENT_SLOT, applyHallway, CFG } from '../src/hallway/config.js';
import { createPeople } from '../src/hallway/people.js';
import { createNetwork } from '../src/hallway/network.js';
import { parseNotes } from '../src/hallway/sound.js';
import { pickSource } from '../src/hallway/tracking.js';
import { parseLibrary } from '../src/shared/library.js';
import { connect, field, reveal } from '../src/shared/config.js';

// Feeds one person for `seconds` at 30 Kinect frames per second, x(t) in metres across the room.
function run(people, from, seconds, x, slot = 0) {
	for (let t = from; t < from + seconds; t += 1 / 30) people.update(1 / 30, [{ slot, t, x: x(t), z: 2.5 }], 6);
	return from + seconds;
}

test('walking past makes wind in the walking direction, no gather', () => {
	const people = createPeople(CFG), s = people.slots[0];
	run(people, 0, 2, (t) => -2 + 1.2 * t);
	assert.ok(s.wind > 0.9, `wind ${s.wind}`);
	assert.equal(s.gather, 0);
	assert.ok(s.vx > 0, 'wind points the way the person walks');
});

test('standing still gathers, walking on dissolves it', () => {
	const people = createPeople(CFG), s = people.slots[0];
	// ~1 cm Kinect jitter = standing
	let t = run(people, 0, CFG.people.stillDelay / 2, (tt) => 0.3 + 0.006 * Math.sin(tt * 37));
	assert.equal(s.gather, 0, 'not yet: stillDelay');
	t = run(people, t, CFG.people.stillDelay + CFG.people.attack, () => 0.3);
	assert.equal(s.gather, 1);
	assert.ok(s.wind < 0.05, `wind ${s.wind}`);
	run(people, t, CFG.people.release + 0.5, (tt) => 0.3 + 1.2 * (tt - t));
	assert.equal(s.gather, 0);
});

test('a person who leaves fades out; a new one appears where they are', () => {
	const people = createPeople(CFG), s = people.slots[0];
	run(people, 0, 4, () => 1);
	for (let i = 0; i < 30 * (CFG.people.release + 0.5); i++) people.update(1 / 30, [], 6);
	assert.equal(s.seen, false);
	assert.equal(s.gather, 0);
	people.update(1 / 30, [{ slot: 0, t: 100, x: -1, z: 2 }], 6);
	assert.equal(s.x, -1 * 6 / CFG.kinect.width, 'no slide across the wall from the old position');
});

test('nobody there: the ambient visitor gathers a material now and then, and leaves when someone comes', () => {
	const a = CFG.people.ambient, people = createPeople(CFG, () => 0.75), s = people.slots[AMBIENT_SLOT];
	const idle = (seconds) => { for (let i = 0; i < 30 * seconds; i++) people.update(1 / 30, [], 6); };
	idle(a.gap - 0.5);
	assert.equal(s.seen, false, 'not before the gap');
	idle(1 + CFG.people.stillDelay + CFG.people.attack);
	assert.equal(s.gather, 1, 'stands still, so it gathers');
	assert.equal(s.wind, 0);
	assert.ok(Math.abs(s.x - 0.25 * a.spread * 6) < 1e-9, `at the random spot, on the wall: ${s.x}`);
	run(people, 0, CFG.people.release + 0.5, () => 1);
	assert.equal(s.seen, false, 'a real person sends it away');
	assert.equal(s.gather, 0);
});

test('notes become frequencies, anything invalid makes the whole list invalid', () => {
	const [a4, d2, fs3, bb3, raw] = parseNotes('A4 D2 F#3 Bb3 110');
	assert.equal(a4, 440);
	assert.ok(Math.abs(d2 - 73.42) < 0.01);
	assert.ok(Math.abs(fs3 - 185.0) < 0.01);
	assert.ok(Math.abs(bb3 - 233.08) < 0.01);
	assert.equal(raw, 110);
	assert.equal(parseNotes('A4 H4'), null);
	assert.equal(parseNotes('A4 10'), null); // below 20 Hz
	assert.equal(parseNotes(''), null);
});

test('network: someone standing forms a material, someone walking only leaves a wake', () => {
	const read = (f) => readFileSync(new URL(`../public/photos/${f}`, import.meta.url), 'utf8');
	const network = createNetwork({ library: parseLibrary(read('photos.csv'), read('groups.csv')), colours: [] });
	const slot = (x, s, vx, wind) => ({ x, y: 0, s, vx, vy: 0, wind });
	const slots = [slot(-1, 1, 0, 0), slot(2, 0, 1.2, 1), ...Array.from({ length: 6 }, () => slot(0, 0, 0, 0))];
	const cfg = { field, reveal, connect };
	for (let i = 0; i < 10; i++) network.update({ dt: 0.1, now: i / 10, time: 1, slots, wall: { x: 6, y: 2.5 }, cfg });
	const d = network.texture.image.data;
	const col = (row, k) => [...d.slice((row * 8 + k) * 4, (row * 8 + k) * 4 + 4)];
	const formed = [0, 1, 2, 3].map((k) => col(0, k)).filter((m) => m[3] >= 0);
	assert.equal(formed.length, 1, 'one material');
	assert.deepEqual(formed[0].slice(0, 2), [-1, 0], 'where the standing person is');
	assert.deepEqual(col(2, 1), [Math.fround(1.2), 0, 1, Math.fround(CFG.wakeRadius)], 'the walker: wind and its radius');
	assert.equal(col(2, 0)[2], 0, 'no wake for someone standing still');
});

test('applyHallway: no words or hidden names, material particles in step with the web', () => {
	const concepts = { on: true }, reveal = { hidden: 0.06, points: 480000 };
	applyHallway({ concepts, reveal }, 150000);
	assert.deepEqual([concepts.on, reveal.hidden, reveal.points], [false, 0, 180000]);
});

test('tracking: the Kinect on Windows, the webcam elsewhere, ?kinect= overrides', () => {
	assert.deepEqual(pickSource(null, 'Windows'), { kind: 'kinect', url: 'ws://127.0.0.1:8181' });
	assert.deepEqual(pickSource(null, 'Win32'), { kind: 'kinect', url: 'ws://127.0.0.1:8181' });
	assert.deepEqual(pickSource(null, 'macOS'), { kind: 'camera' });
	assert.deepEqual(pickSource(null, 'MacIntel'), { kind: 'camera' });
	assert.deepEqual(pickSource('ws://192.168.1.20:8181', 'macOS'), { kind: 'kinect', url: 'ws://192.168.1.20:8181' });
	for (const kind of ['sim', 'camera', 'off']) assert.deepEqual(pickSource(kind, 'Windows'), { kind });
	assert.deepEqual(pickSource('nonsense', 'macOS'), { kind: 'camera' }, 'unknown values fall back to the platform');
});
