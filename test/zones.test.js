// Checks for src/wall/zones.js: how long a phone's product pick stays on the wall.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createZones } from '../src/wall/zones.js';
import { field, portal } from '../src/shared/config.js';

const groups = [{ start: 0, count: 10 }, { start: 10, count: 10 }];
const cfg = { radius: 0.9, drift: 0.25, fade: 1, productHold: 7, productEnergy: 0, testGroup: -1, testSlot: 2 };

// run the zones from `from` to `to` seconds at 60 fps, return the slots
function run(zones, from, to) {
	let slots;
	for (let t = from; t < to - 1e-9; t += 1 / 60) slots = zones.update(1 / 60, t);
	return slots;
}

test('a picked product stays productHold seconds, then lets go; a new pick shows again', () => {
	const zones = createZones(groups, cfg);
	zones.setAssignments([null, null, { sid: 'a', group: 0, product: 3 }]);
	let z = run(zones, 0, 6.9)[2];
	assert.ok(z.s > 0.99 && z.product === 3, 'on the wall while it is held');
	z = run(zones, 6.9, 9)[2];
	assert.ok(z.s < 0.2, `fading out after 7 s, got ${z.s}`);
	z = run(zones, 9, 12)[2];
	assert.equal(z.owner, null, 'zone free again although the phone still holds the pick');
	zones.setAssignments([null, null, { sid: 'a', group: 0, product: 4 }]);
	z = run(zones, 12, 15)[2];
	assert.ok(z.s > 0.9 && z.product === 4, 'the next pick forms again');
});

test('a subcategory without a product stays; productHold 0 keeps products too', () => {
	const zones = createZones(groups, { ...cfg, productHold: 0 });
	zones.setAssignments([{ sid: 'a', group: 1, product: -1 }, { sid: 'b', group: 0, product: 2 }]);
	const [cat, prod] = run(zones, 0, 20);
	assert.ok(cat.s > 0.99);
	assert.ok(prod.s > 0.99);
});

test('a product forms without the energy wave (Product Energy), a subcategory keeps it', () => {
	const zones = createZones(groups, { ...cfg, productEnergy: 0.25 });
	zones.setAssignments([{ sid: 'a', group: 1, product: -1 }, { sid: 'b', group: 0, product: 2 }]);
	run(zones, 0, 1);
	const data = zones.texture.image.data;
	const width = zones.texture.image.width;
	const energy = (z) => data[(width + z) * 4 + 3]; // row 1, .w
	assert.equal(energy(0), 1);
	assert.equal(energy(1), 0.25);
});

test('the LED portal: three materials per LED wall, none across the corner where the walls meet', () => {
	const W = field.wallSizeX / 2; // each LED wall shows half of the wall image
	const reach = portal.materialSize / 2 + portal.zoneDrift; // how far a material reaches from its slot
	const sides = portal.slots.map(([x]) => Math.sign(x));
	assert.equal(sides.filter((s) => s < 0).length, 3);
	assert.equal(sides.filter((s) => s > 0).length, 3);
	for (const [x] of portal.slots) {
		assert.ok(Math.abs(x) - reach >= 0, `slot ${x} reaches round the corner`);
		assert.ok(Math.abs(x) + reach <= W, `slot ${x} reaches past the front`);
	}
});
