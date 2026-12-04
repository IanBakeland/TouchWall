// End-to-end check of the LiDAR processing: the fake wall's whole 48 s visitor script
// (bridge/server.py fake_scene) replayed through src/lidar/pipeline.js, revolution by
// revolution, without a browser or a real-time wait. Covers: empty wall with stray
// reflections, one moving hand, calibration on four held corners, three hands with
// dropouts, a leaning visitor and a fast swipe.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

import { createPipeline } from '../src/lidar/pipeline.js';

// All revolutions of one loop, 10 per second, from the same Python code the bridge runs.
// PYTHONHASHSEED pins the stray reflections, so the test is the same every run.
const script = `
import json, sys
sys.path.insert(0, 'bridge')
from server import _room_rays, fake_scan
rays = _room_rays()
print(json.dumps({'a': [round(a, 2) for a, _, _, _ in rays], 'd': [fake_scan(rays, i / 10) for i in range(480)]}))
`;
const scans = JSON.parse(execFileSync('python3', ['-c', script], {
	env: { ...process.env, PYTHONHASHSEED: '0' },
	maxBuffer: 64 * 1024 * 1024, // ~2 MB of JSON
}));

// The fake image is x -3000..3000, y 400..2900 mm on the wall (see server.py).
const toImage = (x, y) => ({ x: (x + 3000) / 6000, y: (y - 400) / 2500 });

test('the fake visitor script, revolution by revolution', (ctx) => {
	const p = createPipeline();
	const view = { rotate: 0, mirror: false };
	const at = (t) => p.step(scans.a, scans.d[Math.round(t * 10)], view);
	// Every revolution must be stepped, in order: the tracker remembers the previous ones.
	const run = (from, to) => {
		for (let t = from; t < to - 1e-9; t += 0.1) at(t);
	};
	const share = (from, to, ok) => {
		let n = 0;
		let good = 0;
		for (let t = from; t < to - 1e-9; t += 0.1) {
			n++;
			if (ok(at(t), t)) good++;
		}
		return good / n;
	};

	// 0-4 s: learning, then an empty wall with a stray reflection every revolution
	assert.equal(share(0, 4, (o) => o.frame.tracked.length === 0), 1, 'no stray ever becomes a touch');
	run(4, 4.3); // the hand lands at 4 s and is confirmed on its second revolution

	// 4-16 s: one hand, nothing calibrated yet: tracked, but nothing goes to the particles
	const one = share(4.3, 15, (o) => o.frame.tracked.length === 1 && o.touches.length === 0);
	assert.ok(one > 0.95, `one hand tracked ${(one * 100).toFixed(0)} % of the time`);

	// 15-24 s: calibrate on the four held corners
	p.startCalibration();
	let done = -1;
	for (let t = 15; t < 24 && done < 0; t += 0.1) if (at(t).calibrated) done = t;
	assert.ok(done > 16, `calibrated at ${done.toFixed(1)} s`);
	run(done + 0.1, 24.3); // the last corner is lifted, the three hands arrive
	const expected = [[-2400, 650], [2400, 650], [2400, 2650], [-2400, 2650]];
	p.corners.forEach((c, i) => assert.ok(Math.hypot(c.x - expected[i][0], c.y - expected[i][1]) < 80,
		`corner ${i + 1} at ${c.x.toFixed(0)}, ${c.y.toFixed(0)}`));

	// 24-34 s: three hands, each touch within 2 % of the image from where its hand really is
	let worst = 0;
	const three = share(24.3, 34, (o, t) => {
		const hands = [
			toImage(-1800 + 600 * Math.sin(t), 1200 + 400 * Math.cos(t * 1.3)),
			toImage(1500 + 500 * Math.cos(t * 0.9), 1900 + 300 * Math.sin(t * 1.7)),
			toImage(300 * Math.sin(t * 0.5), 2400),
		];
		for (const s of o.touches) worst = Math.max(worst, Math.min(...hands.map((h) => Math.hypot(s.x - h.x, s.y - h.y))));
		return o.touches.length === 3;
	});
	assert.ok(three > 0.9, `three touches ${(three * 100).toFixed(0)} % of the time (dropouts are held)`);
	assert.ok(worst < 0.02, `worst position error ${(worst * 100).toFixed(1)} % of the image`);
	ctx.diagnostic(`one hand ${(one * 100).toFixed(0)} %, three hands ${(three * 100).toFixed(0)} %, ` +
		`worst error ${(worst * 100).toFixed(2)} % of the image (${(worst * 6000).toFixed(0)} mm), calibrated at ${done.toFixed(1)} s`);

	// 34-40 s: someone leans on the wall: never a touch (after the three hands' 0.2 s hold)
	run(34, 34.3);
	assert.equal(share(34.3, 40, (o) => o.touches.length === 0), 1, 'a leaning visitor is ignored');

	// 40-48 s: a fast swipe (up to ~7 m/s) stays one touch
	run(40, 40.3);
	const swipe = share(40.3, 48, (o) => o.touches.length === 1);
	assert.ok(swipe > 0.9, `swipe tracked ${(swipe * 100).toFixed(0)} % of the time`);
	ctx.diagnostic(`swipe ${(swipe * 100).toFixed(0)} %`);
});
