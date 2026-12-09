// Checks for the phone-to-zone bookkeeping in server/zoneSessions.js (npm test).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createZoneSessions } from '../server/zoneSessions.js';

// 2 slots, 3 groups, photos 0-1 in group 0 and photo 2 in group 2; fake clock in seconds
function setup() {
	const clock = { t: 0 };
	const zs = createZoneSessions({
		maxZones: 2,
		timeout: 90,
		fade: 2.5,
		groupCount: 3,
		photoGroups: [0, 0, 2],
		now: () => clock.t,
	});
	return { zs, clock };
}

test('phones get slots in order, a third phone waits', () => {
	const { zs } = setup();
	assert.equal(zs.select('a', 0).slot, 0);
	assert.equal(zs.select('b', 1).slot, 1);
	assert.equal(zs.select('c', 2).slot, null);
	assert.deepEqual(zs.snapshot().map((s) => s.sid), ['a', 'b']);
});

test('a freed slot goes to the waiting phone only after the fade', () => {
	const { zs, clock } = setup();
	zs.select('a', 0);
	zs.select('b', 1);
	zs.select('c', 2);
	zs.clear('a');
	assert.equal(zs.ping('c').slot, null); // slot 0 is still fading out
	clock.t = 2.6;
	assert.equal(zs.ping('c').slot, 0);
});

test('a quiet phone expires after the timeout, a pinging one stays', () => {
	const { zs, clock } = setup();
	zs.select('a', 0);
	zs.select('b', 1);
	clock.t = 60;
	zs.ping('b');
	clock.t = 100;
	assert.deepEqual(zs.snapshot().map((s) => s?.sid ?? null), [null, 'b']);
	// a ping after expiry does not bring the phone back: it has to choose again
	assert.equal(zs.ping('a').slot, null);
});

test('only a phone showing a product can tilt it; a new product starts level', () => {
	const { zs } = setup();
	zs.select('a', 0);
	zs.tilt('a', 50, 50);
	assert.deepEqual(zs.snapshot()[0].tilt, [0, 0], 'a subcategory has nothing to tilt');
	zs.product('a', 1);
	zs.tilt('a', 30, -120);
	assert.deepEqual(zs.snapshot()[0].tilt, [30, -100]);
	zs.product('a', 0);
	assert.deepEqual(zs.snapshot()[0].tilt, [0, 0]);
	zs.tilt('ghost', 10, 10);
	assert.equal(zs.snapshot()[1], null, 'an unknown phone gets no zone by tilting');
});

test('a product sets its own group; invalid input changes nothing or clears', () => {
	const { zs } = setup();
	zs.select('a', 0);
	assert.deepEqual(zs.product('a', 2), { slot: 0, group: 2, product: 2 });
	assert.deepEqual(zs.product('a', 99), { slot: 0, group: 2, product: 2 });
	assert.deepEqual(zs.product('a', 1.5), { slot: 0, group: 2, product: 2 });
	// out-of-range group = clear (TouchDesigner: Select(-1))
	assert.deepEqual(zs.select('a', 3), { slot: null, group: null, product: -1 });
	assert.deepEqual(zs.snapshot(), [null, null]);
});

test('a product pick while all slots are busy takes the slot held longest', () => {
	const { zs, clock } = setup();
	zs.product('a', 0);
	clock.t = 1;
	zs.product('b', 2);
	clock.t = 2;
	const c = zs.product('c', 1);
	assert.equal(c.slot, 0, 'the newest visitor gets the place of the oldest');
	assert.deepEqual(zs.snapshot().map((s) => s.sid), ['c', 'b']);
	assert.equal(zs.ping('a').group, null, 'the oldest sees its place expire');
	clock.t = 3;
	assert.equal(zs.product('b', 0).slot, 1, 'another pick on a held slot keeps that slot');
	assert.equal(zs.select('d', 0).slot, null, 'a subcategory still waits in line');
});

test('nobody is pushed off for a slot that is only fading out', () => {
	const { zs } = setup();
	zs.product('a', 0);
	zs.product('b', 2);
	zs.clear('a');
	assert.equal(zs.product('c', 1).slot, null);
	assert.equal(zs.ping('b').slot, 1);
});
