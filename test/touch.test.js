// Checks for src/touch.js: the part of the wall that turns pointers into touch slots.
// Runs in Node without a browser (npm test). The canvas is a stand-in that only does
// what touch.js uses: events, a bounding box and pointer capture.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createTouch } from '../src/wall/touch.js';
import { createInvite } from '../src/wall/invite.js';
import { MAX_TOUCHES } from '../src/shared/config.js';

// A 600 x 250 px canvas showing a 6 x 2.5 m wall: 1 px = 1 cm, centre = (300, 125).
function setup(overrides = {}) {
	const canvas = new EventTarget();
	canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 250 });
	canvas.setPointerCapture = () => {};
	const cfg = {
		radius: 0.45, attack: 1, release: 2, followLag: 0, useMouse: true, useLidar: true,
		testTouch: false, testPosX: 0, testPosY: 0, matchDist: 0.8, ...overrides,
	};
	const touch = createTouch(canvas, cfg, () => ({ x: 6, y: 2.5 }));
	const pointer = (type, pointerId, clientX = 300, clientY = 125) =>
		canvas.dispatchEvent(Object.assign(new Event(type), { pointerId, clientX, clientY }));
	// advance the touch state by `seconds` in 60 fps steps
	const run = (seconds) => {
		let slots;
		for (let t = 0; t < seconds - 1e-9; t += 1 / 60) slots = touch.update(1 / 60);
		return slots;
	};
	return { pointer, run, touch };
}

const live = (slots) => slots.filter((s) => s.s > 0);

test('a held pointer fades in over Attack, at its spot on the wall', () => {
	const { pointer, run } = setup();
	pointer('pointerdown', 1, 450, 25); // 1.5 m right of centre, 1 m up
	const half = run(0.5);
	assert.ok(Math.abs(live(half)[0].s - 0.5) < 0.02, 'half strength after half the attack time');
	const [slot] = live(run(0.6));
	assert.equal(slot.s, 1);
	assert.ok(Math.abs(slot.x - 1.5) < 1e-9 && Math.abs(slot.y - 1) < 1e-9);
	assert.equal(slot.r, 0.45);
});

test('pointerup fades the touch out over Release', () => {
	const { pointer, run } = setup();
	pointer('pointerdown', 1);
	run(1.1);
	pointer('pointerup', 1);
	assert.ok(live(run(1)).length === 1, 'still fading after half the release time');
	assert.equal(live(run(1.1)).length, 0);
});

test('losing pointer capture also releases the touch (no stuck formation)', () => {
	const { pointer, run } = setup();
	pointer('pointerdown', 1);
	run(1.1);
	pointer('lostpointercapture', 1);
	assert.equal(live(run(2.1)).length, 0);
});

test('a moving finger keeps its slot; two far-apart fingers get two slots', () => {
	const { pointer, run } = setup();
	pointer('pointerdown', 1, 100, 125);
	run(0.5);
	const first = live(run(0.1))[0];
	pointer('pointermove', 1, 130, 125); // 30 cm: within matchDist
	assert.strictEqual(live(run(0.1))[0], first);
	pointer('pointerdown', 2, 500, 125); // 4 m away: a new slot
	assert.equal(live(run(0.1)).length, 2);
});

test('a fast swipe keeps its slot, although the smoothed slot trails the finger by metres', () => {
	const { pointer, run } = setup({ followLag: 0.25 });
	pointer('pointerdown', 1, 50, 125);
	run(0.3);
	for (let x = 50; x <= 550; x += 10) { // 5 m in 0.85 s: about 6 m/s, 10 cm per frame
		pointer('pointermove', 1, x, 125);
		const slots = run(1 / 60);
		assert.equal(live(slots).length, 1, `still one touch at x = ${x} px`);
	}
});

test('more fingers than slots: the extra ones are ignored, nothing breaks', () => {
	const { pointer, run } = setup();
	for (let id = 0; id < MAX_TOUCHES + 3; id++) pointer('pointerdown', id, 20 + id * 50, 125);
	const slots = run(1.1);
	assert.equal(slots.length, MAX_TOUCHES);
	assert.equal(live(slots).length, MAX_TOUCHES);
});

test('Use Mouse off ignores pointers; Test Touch adds a fixed touch', () => {
	const { pointer, run } = setup({ useMouse: false, testTouch: true, testPosX: 0.3, testPosY: -0.2 });
	pointer('pointerdown', 1, 0, 0);
	const slots = live(run(1.1));
	assert.equal(slots.length, 1);
	assert.ok(Math.abs(slots[0].x - 0.3) < 1e-9 && Math.abs(slots[0].y + 0.2) < 1e-9);
});

test('LiDAR touches (0..1 of the image, y down) land at the right spot in wall meters', () => {
	const { touch, run } = setup({ useMouse: false });
	touch.setLidar([{ x: 0.75, y: 0.1 }]); // right half, near the top
	const [slot] = live(run(1.1));
	assert.ok(Math.abs(slot.x - 1.5) < 1e-9, `x ${slot.x}`); // (0.75 - 0.5) * 6 m
	assert.ok(Math.abs(slot.y - 1) < 1e-9, `y ${slot.y}`); // (0.5 - 0.1) * 2.5 m
});

test('an empty LiDAR list releases the touch; Use LiDAR off ignores it', () => {
	const { touch, run } = setup();
	touch.setLidar([{ x: 0.5, y: 0.5 }, { x: 0.1, y: 0.9 }]);
	assert.equal(live(run(1.1)).length, 2, 'two visitors, two slots');
	touch.setLidar([]);
	assert.equal(live(run(2.1)).length, 0);
	const off = setup({ useLidar: false });
	off.touch.setLidar([{ x: 0.5, y: 0.5 }]);
	assert.equal(live(off.run(1.1)).length, 0);
});

test('the invite touch is weak, does not count as touching, and a real touch takes over', () => {
	const { pointer, touch, run } = setup();
	touch.setInvite({ x: 1, y: 0, s: 0.3 });
	const [slot] = live(run(1.1));
	assert.ok(Math.abs(slot.s - 0.3) < 1e-9, `capped at the invite's strength, got ${slot.s}`);
	assert.equal(touch.touching, false);
	assert.equal(slot.invite, true, 'marked, so it gets no material (network.js)');
	pointer('pointerdown', 1, 400, 125); // on the invite's spot: same slot, full strength
	assert.equal(touch.touching, false, 'updated on the next frame');
	touch.setInvite(null);
	const [hand] = live(run(1.1));
	assert.equal(hand.s, 1);
	assert.equal(hand.invite, false);
	assert.equal(touch.touching, true);
});

test('the call to touch shows to someone near, in front of the sensor, and gives way to a touch', () => {
	const el = { style: { setProperty() {} } };
	const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 250 }) };
	const cfg = { inviteAfter: 5, inviteX: 0.25, inviteScale: 1, inviteStrength: 0.3 };
	const invite = createInvite(el, canvas, cfg);
	const wall = { x: 6, y: 2.5 };
	let p;
	const step = (seconds, near, touching = false) => {
		for (let t = 0; t < seconds - 1e-9; t += 1 / 60) p = invite.update(1 / 60, touching, near, wall);
		return p;
	};
	assert.equal(step(10, false), null, 'nobody near: nothing');
	const shown = step(1.1, true); // someone walks up to a quiet wall: at once, faded in after 1 s
	assert.equal(shown.x, -1.5, 'a quarter across the 6 m wall');
	assert.ok(Math.abs(shown.s - 0.3) < 1e-9, 'full invite strength once faded in');
	assert.equal(el.style.opacity, '1.000');
	assert.equal(step(0.1, true, true), null, 'a touch sends it away');
	assert.equal(step(4.8, true), null, 'and it waits inviteAfter seconds off the wall');
	assert.ok(step(1.2, true).s > 0.29, 'then asks again');
	const leaving = step(0.5, false);
	assert.ok(leaving.s > 0.1 && leaving.s < 0.2, `fades out when they walk away, got ${leaving.s}`);
	assert.equal(step(0.6, false), null);
	assert.equal(el.style.opacity, '0');
	step(6, true);
	invite.reset();
	assert.equal(el.style.opacity, '0');
	assert.equal(step(1, true), null, 'after leaving the live stage it waits the full spell again');
});

test('a moving hand gets a smoothed velocity (hand wake), a released slot none', () => {
	const { pointer, run } = setup();
	pointer('pointerdown', 1, 300, 125);
	run(1);
	// move 1 m to the right over 1 s in 60 steps of 1 cm (1 px = 1 cm)
	let slots;
	for (let i = 1; i <= 60; i++) {
		pointer('pointermove', 1, 300 + i * (100 / 60), 125);
		slots = run(1 / 60);
	}
	const [slot] = live(slots);
	assert.ok(Math.abs(slot.vx - 1) < 0.05, `vx ~ 1 m/s, got ${slot.vx}`);
	assert.ok(Math.abs(slot.vy) < 1e-6);
	pointer('pointerup', 1);
	const after = run(3);
	assert.ok(after.every((s) => s.vx === 0 && s.vy === 0));
});
