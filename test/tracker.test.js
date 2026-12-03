// Checks for src/lidar/tracker.js: confirmation, dropout hold and stable ids.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createTracker } from '../src/lidar/tracker.js';

const at = (x, y = 1000) => ({ x, y });

test('a touch counts from its second revolution; a one-off stray never does', () => {
	const tr = createTracker();
	assert.equal(tr.update([at(0)]).length, 0);
	assert.equal(tr.update([at(10)]).length, 1);
	// strays at random spots, one revolution each
	const strays = createTracker();
	for (const x of [-3000, 2000, -500, 3200, 900]) assert.equal(strays.update([at(x)]).length, 0);
});

test('a confirmed touch survives a short dropout at its last position, then ends', () => {
	const tr = createTracker({ hold: 2 });
	tr.update([at(0)]);
	const [first] = tr.update([at(5)]);
	let out = tr.update([]);
	assert.equal(out.length, 1);
	assert.equal(out[0].missed, 1);
	assert.equal(out[0].x, 5);
	out = tr.update([at(20)]); // back: same track
	assert.equal(out[0].id, first.id);
	assert.equal(out[0].missed, 0);
	tr.update([]);
	tr.update([]);
	assert.equal(tr.update([]).length, 0, 'gone after more than `hold` empty revolutions');
});

test('a fast swipe keeps its track once confirmed', () => {
	const tr = createTracker();
	tr.update([at(-3000)]);
	const id = tr.update([at(-2950)])[0].id;
	for (let x = -2300; x <= 3000; x += 650) {
		const out = tr.update([at(x)]); // 650 mm per revolution = 6.5 m/s
		assert.equal(out.length, 1);
		assert.equal(out[0].id, id);
	}
});

test('two hands keep their own ids, also when one disappears', () => {
	const tr = createTracker();
	tr.update([at(-1000), at(1000)]);
	const [a, b] = tr.update([at(-990), at(1010)]);
	assert.notEqual(a.id, b.id);
	const out = tr.update([at(1030)]);
	assert.equal(out.find(t => t.missed === 0).id, b.id);
	assert.equal(out.find(t => t.missed === 1).id, a.id);
});
