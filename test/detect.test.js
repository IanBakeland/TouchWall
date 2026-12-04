// Checks for src/lidar/detect.js: lidar geometry, background learning, clustering and the
// four-corner calibration. A synthetic scene: a floor 2 m below the lidar, then a hand.
// Ported from TouchLidarTest/tests/touch.test.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
	calibrate, cluster, createCalibrator, createDetector, fromRaw, homography, project, TARGETS, toRaw, toWall,
} from '../src/lidar/detect.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

// a scene: floor 2 m below (only the lower half hits anything), one point every 0.75°
const angles = Array.from({ length: 480 }, (_, i) => i * 0.75);
const floor = (a) => {
	const c = Math.cos((a * Math.PI) / 180);
	return c > 0.2 ? 2000 / c : 6000;
};
const empty = angles.map(floor);
// a hand 1.2 m down, slightly right: the rays at 4..7.5° stop at it
const hand = angles.map((a, i) => (a >= 4 && a <= 7.5 ? 1200 : empty[i]));

function learnt(opts = {}) {
	const det = createDetector({ learnRevs: 3, ...opts });
	for (let i = 0; i < 3; i++) det.update(angles, empty);
	return det;
}

test('polar to wall: 0° is straight down, 90° to the right, mirror flips x', () => {
	let p = toWall(0, 1000);
	assert.ok(near(p.x, 0) && near(p.y, 1000));
	p = toWall(90, 1000);
	assert.ok(near(p.x, 1000) && near(p.y, 0));
	assert.ok(near(toWall(90, 1000, 0, true).x, -1000));
});

test('toRaw undoes rotate + mirror, so a calibration in the raw frame survives view changes', () => {
	const raw = toWall(37, 1500);
	const turned = toRaw(toWall(37, 1500, 25, true), 25, true);
	assert.ok(near(raw.x, turned.x) && near(raw.y, turned.y));
	const back = fromRaw(toRaw({ x: 300, y: 1200 }, 25, true), 25, true);
	assert.ok(near(back.x, 300) && near(back.y, 1200), 'fromRaw inverts toRaw');
});

test('the empty wall has no touches; a hand on it is one touch at the right spot', () => {
	const det = createDetector({ learnRevs: 3 });
	for (let i = 0; i < 3; i++) assert.equal(det.update(angles, empty).touches.length, 0);
	assert.equal(det.learning, false);
	assert.equal(det.update(angles, empty).touches.length, 0);
	const { touches } = det.update(angles, hand);
	assert.equal(touches.length, 1);
	const [t] = touches;
	assert.ok(t.y > 1150 && t.y < 1220 && t.x > 80 && t.x < 160, JSON.stringify(t));
});

test('mirroring after learning keeps the background and flips touch x', () => {
	const { touches } = learnt().update(angles, hand, { mirror: true });
	assert.equal(touches.length, 1);
	assert.ok(touches[0].x < -80 && touches[0].x > -160);
});

test('angles outside 0..360 wrap into the background bins', () => {
	const det = createDetector({ learnRevs: 1 });
	det.update([-0.5, 360], [2000, 2000]);
	assert.equal(det.update([-0.5, 360], [2000, 2000]).touches.length, 0);
});

test('clustering: two hands far apart are two touches, one stray point is noise', () => {
	assert.equal(cluster([]).length, 0);
	const pts = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 900, y: 0 }, { x: 920, y: 5 }, { x: 2000, y: 0 }];
	assert.equal(cluster(pts).length, 2);
	// a point that bridges two groups merges them
	assert.equal(cluster([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 0 }]).length, 1);
});

// ─── Calibration ───

// a skewed (keystoned) quad: the top of the image is wider than the bottom
const quad = [{ x: -500, y: 900 }, { x: 500, y: 900 }, { x: 400, y: 1400 }, { x: -400, y: 1400 }];

test('the homography maps each corner exactly onto its target', () => {
	const h = homography(quad, TARGETS);
	quad.forEach((q, i) => {
		const s = project(h, q);
		assert.ok(near(s.x, TARGETS[i].x) && near(s.y, TARGETS[i].y));
	});
	assert.ok(near(project(h, { x: 0, y: 1150 }).x, 0.5), 'centre line stays centred');
	assert.equal(project([0, 0, 0, 0, 0, 0, 0, 1, -1], { x: 0, y: 0 }), null, 'behind the horizon');
});

test('calibrate() accepts convex quads in either winding and rejects bad corner sets', () => {
	assert.ok(calibrate(quad));
	assert.ok(calibrate([...quad].reverse()), 'lidar mirrored or not');
	assert.equal(calibrate([quad[0], quad[2], quad[1], quad[3]]), null, 'crossed order (bow tie)');
	assert.equal(calibrate([quad[0], quad[0], quad[2], quad[3]]), null, 'the same spot twice');
	assert.equal(calibrate([quad[0], quad[1], quad[2]]), null, 'three corners');
	for (const junk of [null, 'x', {}, [1, 2, 3, 4], [...quad.slice(0, 3), { x: NaN, y: 0 }]]) {
		assert.equal(calibrate(junk), null);
	}
});

test('the calibrator needs one still touch per corner and a release in between', () => {
	const touchAt = (p) => [{ raw: p }];
	const cal = createCalibrator({ holdRevs: 3 });
	for (const [i, q] of quad.entries()) {
		assert.equal(cal.step, i);
		let out;
		for (let r = 0; r < 3; r++) out = cal.update(touchAt({ x: q.x + r, y: q.y })); // mm jitter is fine
		if (i < 3) {
			assert.equal(out, null);
			cal.update(touchAt(q)); // still pressed: ignored
			assert.equal(cal.step, i + 1, 'a long press fills only one corner');
			cal.update([]); // lift off
		} else {
			assert.ok(out.zone && out.corners.length === 4);
		}
	}
	// a moving hand never captures a corner, and two hands do not count
	const moving = createCalibrator({ holdRevs: 3 });
	for (let r = 0; r < 10; r++) moving.update(touchAt({ x: r * 50, y: 1000 }));
	moving.update([{ raw: quad[0] }, { raw: quad[1] }]);
	assert.equal(moving.step, 0);
	// unusable corners end in an error instead of a zone
	const bad = createCalibrator({ holdRevs: 1 });
	let res;
	for (const q of [quad[0], quad[2], quad[1], quad[3]]) {
		res = bad.update(touchAt(q));
		bad.update([]);
	}
	assert.ok(res.error);
});

test('far away, rays fan out: a wider gap still joins, and one point can be a hand', () => {
	// 4.4 m from the lidar neighbouring rays are ~55 mm apart; one missed ray makes a 110 mm gap
	const far = [{ x: 3000, y: 3200 }, { x: 3080, y: 3200 }];
	assert.equal(cluster(far).length, 1, 'joined: the join distance grows with distance');
	assert.equal(cluster([{ x: 0, y: 1000 }, { x: 90, y: 1000 }]).length, 0, 'near the lidar 90 mm is two strays');
	assert.equal(cluster([{ x: 3000, y: 3200 }]).length, 1, 'a single point far away counts');
	assert.equal(cluster([{ x: 0, y: 1500 }]).length, 0, 'a single point nearby does not');
});

test('a group wider than a hand (someone leaning on the wall) is ignored, not a touch', () => {
	const det = learnt();
	const body = angles.map((a, i) => (a >= 2 && a <= 20 ? 1200 : empty[i])); // ~380 mm wide at 1.2 m
	const out = det.update(angles, body);
	assert.equal(out.touches.length, 0);
	assert.equal(out.ignored.length, 1);
	assert.ok(out.ignored[0].w > 350);
});

test('the edge of an object is no touch, even when the rays land a little differently', () => {
	// Something ends at 51.9°: nearer than the room behind it. The rays drift a bit every
	// revolution (seen on the real C1), so one may fall just past the edge into a degree that
	// only ever saw the far room while learning.
	const scene = (a) => (a >= 51.9 && a < 60 ? 3340 : a >= 40 && a < 51.9 ? 4400 : floor(a));
	const det = createDetector({ learnRevs: 3 });
	for (let i = 0; i < 3; i++) det.update(angles, angles.map(scene)); // rays at 51.0, 51.75: both far
	const drifted = angles.map((a) => a + 0.2);                          // 51.95 now hits the object
	assert.equal(det.update(drifted, drifted.map(scene)).touches.length, 0, 'no phantom on the edge');
	const withHand = drifted.map((a) => (a >= 54 && a <= 56 ? 2000 : scene(a)));
	assert.equal(det.update(drifted, withHand).touches.length, 1, 'a hand next to the edge still counts');
});

test('the background heals after learning with a hand on the wall', () => {
	const det = createDetector({ learnRevs: 2, healRevs: 5 });
	det.update(angles, hand);
	det.update(angles, hand); // learnt with the hand: that spot looks like wall now
	assert.equal(det.update(angles, hand).touches.length, 0, 'the hand is invisible at first');
	for (let i = 0; i < 5; i++) det.update(angles, empty); // the hand is gone: the bins read farther
	assert.equal(det.update(angles, hand).touches.length, 1, 'after healRevs the spot works again');
});

test('something that stays put for absorbRevs becomes background', () => {
	const det = learnt({ absorbRevs: 4 });
	for (let i = 0; i < 3; i++) assert.equal(det.update(angles, hand).touches.length, 1);
	det.update(angles, hand);
	assert.equal(det.update(angles, hand).touches.length, 0, 'absorbed');
	for (let i = 0; i < 60; i++) det.update(angles, empty); // taken away again: heals back
	assert.equal(det.update(angles, hand).touches.length, 1);
});

test('with a zone, touches get screen coordinates and are flagged inside or outside', () => {
	const det = learnt({ learnRevs: 1 });
	const rect = (dx) => calibrate([
		{ x: -400 + dx, y: 900 }, { x: 400 + dx, y: 900 }, { x: 400 + dx, y: 1300 }, { x: -400 + dx, y: 1300 },
	]);
	const inZone = det.update(angles, hand, {}, rect(0)).touches;
	assert.equal(inZone.length, 1);
	const s = inZone[0].screen;
	assert.ok(s.x > 0.5 && s.x < 0.7 && s.y > 0.6 && s.y < 0.8, JSON.stringify(s));
	assert.equal(inZone[0].inside, true);
	const outside = det.update(angles, hand, {}, rect(1000)).touches;
	assert.equal(outside.length, 1, 'kept, so the verification screen can show it');
	assert.equal(outside[0].inside, false);
	assert.equal(det.update(angles, hand, { rotate: 10, mirror: true }, rect(0)).touches[0].inside, true,
		'the zone ignores view rotate/mirror');
});

test('a touch just past the edge of the image counts and is snapped onto the border', () => {
	const det = learnt();
	const hx = det.update(angles, hand).touches[0].x;
	// a 1 x 1 m image whose right edge is 20 mm left of the hand (corners sit 10 % inside the image)
	const right = hx - 20;
	const zone = calibrate([
		{ x: right - 900, y: 800 }, { x: right - 100, y: 800 }, { x: right - 100, y: 1600 }, { x: right - 900, y: 1600 },
	]);
	const [t] = det.update(angles, hand, {}, zone).touches;
	assert.ok(t.inside, JSON.stringify(t.screen));
	assert.equal(t.screen.x, 1);
	const tooFar = calibrate([
		{ x: right - 1000, y: 800 }, { x: right - 200, y: 800 }, { x: right - 200, y: 1600 }, { x: right - 1000, y: 1600 },
	]);
	assert.equal(det.update(angles, hand, {}, tooFar).touches[0].inside, false, '120 mm past the edge is outside');
});
